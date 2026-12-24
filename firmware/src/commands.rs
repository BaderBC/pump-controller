//! Low-priority, bounded WSS channel. No relay access or scheduled telemetry.
use crate::{display, network::local_cert, snapshot, UPDATE_REQUEST, USB_SERVICE};
use anyhow::{anyhow, ensure, Result};
use ed25519_dalek::{Signature, VerifyingKey};
use esp_idf_svc::{
    ota::{EspOta, EspOtaUpdate},
    sys,
    ws::{
        client::{EspWebSocketClient as Socket, EspWebSocketClientConfig, WebSocketEventType},
        FrameType,
    },
};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::VecDeque,
    sync::{
        atomic::Ordering,
        mpsc::{sync_channel, RecvTimeoutError},
    },
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

struct Transfer<'a> {
    id: String,
    slot: EspOtaUpdate<'a>,
    digest: Sha256,
    signature: [u8; 64],
    total: usize,
    offset: usize,
    since: Instant,
}

fn allowed() -> bool {
    USB_SERVICE.load(Ordering::Acquire) && !snapshot().state.pump
}
fn tx(socket: &mut Socket<'_>, msg: Value) -> Result<()> {
    socket.send(FrameType::Text(false), msg.to_string().as_bytes())?;
    Ok(())
}
fn reply(socket: &mut Socket<'_>, id: &str, ok: bool, msg: &str) -> Result<()> {
    tx(
        socket,
        json!({"type":"reply","id":id,"ok":ok,"message":msg}),
    )
}
fn diagnostics() -> String {
    let s = snapshot();
    format!(
        "ESP32-S3 v{} · {} s · P1={} · TFT={} · heap={} B · errors={}",
        env!("CARGO_PKG_VERSION"),
        s.uptime_s,
        s.state.pump,
        display::AWAKE.load(Ordering::Acquire),
        unsafe { sys::esp_get_free_heap_size() },
        s.errors
    )
}

fn scan() -> Result<String> {
    // Blocking scan only in this worker. Release the driver's full scan list.
    unsafe {
        sys::esp!(sys::esp_wifi_scan_start(std::ptr::null(), true))?;
        let mut count = 0;
        let result = sys::esp_wifi_scan_get_ap_num(&mut count);
        sys::esp_wifi_clear_ap_list();
        sys::esp!(result)?;
        Ok(format!("Liczba widocznych sieci 2,4 GHz: {count}"))
    }
}
fn stream(
    socket: &mut Socket<'_>,
    id: &str,
    size: usize,
    rx: &std::sync::mpsc::Receiver<Packet>,
) -> Result<()> {
    ensure!(allowed(), "Wymagany tryb USB i nieaktywne P1");
    ensure!((65..=1740864).contains(&size));
    let mut pk = [0; 32];
    hex::decode_to_slice(
        option_env!("PUMP_OTA_KEY").ok_or_else(|| anyhow!("Brak klucza OTA"))?,
        &mut pk,
    )?;
    let verify = VerifyingKey::from_bytes(&pk).map_err(|_| anyhow!("Błędny klucz OTA"))?;
    let mut ota = EspOta::new()?;
    let mut t = Transfer {
        id: id.into(),
        slot: ota.initiate_update_with_known_size(size - 64)?,
        digest: Sha256::new(),
        signature: [0; 64],
        total: size,
        offset: 0,
        since: Instant::now(),
    };
    while t.offset < t.total {
        tx(socket, json!({"type":"ack","id":t.id,"offset":t.offset}))?;
        let packet = rx.recv_timeout(Duration::from_secs(12))?;
        let Packet::Binary(data) = packet else {
            return Err(anyhow!("Przerwano transfer"));
        };
        ensure!(allowed() && t.since.elapsed().as_secs() < 180);
        ensure!(data.len() > 4 && data.len() <= 2052 && t.offset + data.len() - 4 <= t.total);
        ensure!(u32::from_be_bytes(data[..4].try_into()?) as usize == t.offset);
        let mut chunk = &data[4..];
        if t.offset == 0 {
            ensure!(
                chunk.len() > 64 && chunk[64] == 0xe9,
                "Nieprawidłowy obraz ESP"
            );
            t.signature.copy_from_slice(&chunk[..64]);
            chunk = &chunk[64..];
        }
        t.digest.update(chunk);
        t.slot.write(chunk)?;
        t.offset += data.len() - 4;
    }
    verify
        .verify_strict(&t.digest.finalize(), &Signature::from_bytes(&t.signature))
        .map_err(|_| anyhow!("Nieprawidłowy podpis"))?;
    let image = t.slot.finish()?;
    ensure!(allowed());
    image.activate()?;
    usb_log!("OTA staged, manual reboot required");
    Ok(())
}
enum Packet {
    Text(Vec<u8>),
    Binary(Vec<u8>),
    Disconnected,
}
fn connect(uri: &str, token: &str) -> Result<()> {
    let (send, rx) = sync_channel(4);
    let headers = format!("Authorization: Bearer {token}\r\n");
    let config = EspWebSocketClientConfig {
        headers: Some(&headers),
        server_cert: local_cert(),
        crt_bundle_attach: if local_cert().is_none() {
            Some(sys::esp_crt_bundle_attach)
        } else {
            None
        },
        buffer_size: 4096,
        task_stack: 8192,
        task_prio: 4,
        reconnect_timeout_ms: Duration::from_secs(8),
        network_timeout_ms: Duration::from_secs(8),
        ping_interval_sec: Duration::from_secs(35),
        pingpong_timeout_sec: Duration::from_secs(20),
        ..Default::default()
    };
    let mut pending = Vec::new();
    let mut socket = Socket::new(uri, &config, Duration::from_secs(4), move |event| {
        let Ok(ev) = event else { return };
        match &ev.event_type {
            WebSocketEventType::Connected => {
                display::SERVER.store(true, Ordering::Relaxed);
                usb_log!("WSS connected");
            }
            WebSocketEventType::Disconnected | WebSocketEventType::Closed => {
                display::SERVER.store(false, Ordering::Relaxed);
                let _ = send.try_send(Packet::Disconnected);
            }
            WebSocketEventType::Text(m) | WebSocketEventType::Binary(m) => {
                if m.is_first() {
                    pending.clear();
                }
                if pending.len() != m.offset() || pending.len() + m.data().len() > 4096 {
                    return;
                }
                pending.extend_from_slice(m.data());
                if m.is_last() {
                    let body = std::mem::take(&mut pending);
                    let _ =
                        send.try_send(if matches!(ev.event_type, WebSocketEventType::Text(_)) {
                            Packet::Text(body)
                        } else {
                            Packet::Binary(body)
                        });
                }
            }
            _ => {}
        }
    })?;
    let mut recent = VecDeque::with_capacity(32);
    let mut logs = false;
    let mut staged = false;
    loop {
        let data = match rx.recv_timeout(Duration::from_secs(3)) {
            Ok(Packet::Disconnected) => {
                logs = false;
                continue;
            }
            Ok(Packet::Text(v)) => v,
            Ok(Packet::Binary(_)) => continue,
            Err(RecvTimeoutError::Timeout) => {
                if logs && socket.is_connected() {
                    tx(&mut socket, json!({"type":"log","message":diagnostics()}))?;
                }
                continue;
            }
            Err(_) => return Err(anyhow!("WSS closed")),
        };
        let Ok(v) = serde_json::from_slice::<Value>(&data) else {
            continue;
        };
        let (Some(id), Some(name), Some(exp)) =
            (v["id"].as_str(), v["name"].as_str(), v["expires"].as_u64())
        else {
            continue;
        };
        let now = SystemTime::now().duration_since(UNIX_EPOCH)?.as_secs();
        if v["type"] != "command" || id.len() != 36 || recent.iter().any(|s| s == id) {
            continue;
        }
        if exp < now || exp > now + 90 {
            reply(&mut socket, id, false, "Komenda wygasła")?;
            continue;
        }
        if recent.len() == 32 {
            recent.pop_front();
        }
        recent.push_back(id.to_owned());
        let mut reboot = false;
        let result: Result<String> = match name {
            "device.status" | "device.diagnostics" => Ok(diagnostics()),
            "display.press" | "display.menu" | "display.home" | "display.detail" => {
                let press = match name {
                    "display.press" => pump_panel::Press::Light,
                    "display.menu" => pump_panel::Press::Menu,
                    "display.home" => pump_panel::Press::Home,
                    _ => pump_panel::Press::Detail,
                };
                display::click(press).map(|name| format!("Ekran · {name}"))
            }
            "logs.subscribe" | "logs.unsubscribe" => {
                logs = name == "logs.subscribe";
                Ok(if logs {
                    "Logi włączone"
                } else {
                    "Logi wyłączone"
                }
                .into())
            }
            "wifi.scan" => scan(),
            "device.restart" if allowed() && UPDATE_REQUEST.swap(false, Ordering::AcqRel) => {
                reboot = true;
                Ok("Restart".into())
            }
            "device.restart" => Err(anyhow!(
                "Wymagane USB, nieaktywne P1 i przytrzymanie J12 przez 6 s"
            )),
            "ota.cancel" => Ok("Anulowano".into()),
            "ota.install" if !staged => stream(
                &mut socket,
                id,
                v["size"].as_u64().unwrap_or_default() as usize,
                &rx,
            )
            .map(|_| {
                staged = true;
                "Obraz zweryfikowany. Wymagany ręczny reset.".into()
            }),
            _ => Err(anyhow!("Polecenie niedostępne")),
        };
        match result {
            Ok(s) => reply(&mut socket, id, true, &s)?,
            Err(e) => reply(&mut socket, id, false, &e.to_string())?,
        }
        if reboot && allowed() {
            thread::sleep(Duration::from_millis(200));
            unsafe { sys::esp_restart() }
        }
    }
}
pub fn run(uri: String, token: String) {
    loop {
        if let Err(e) = connect(&uri, &token) {
            usb_log!("WSS: {e}");
        }
        display::SERVER.store(false, Ordering::Relaxed);
        thread::sleep(Duration::from_secs(15));
    }
}
