use crate::snapshot;
use anyhow::{anyhow, ensure, Result};

use esp_idf_svc::{
    eventloop::EspSystemEventLoop,
    hal::modem::WifiModemPeripheral,
    http::client::{Configuration as HttpConfig, EspHttpConnection, FollowRedirectsPolicy, Method},
    nvs::{EspDefaultNvs, EspDefaultNvsPartition},
    sntp::EspSntp,
    sys,
    wifi::{AuthMethod, BlockingWifi, ClientConfiguration, Configuration, EspWifi},
};
use pump_control::{Report, Reporting};

use std::{
    sync::atomic::Ordering,
    thread,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

pub fn local_cert() -> Option<esp_idf_svc::tls::X509<'static>> {
    #[cfg(feature = "local-bench")]
    return Some(esp_idf_svc::tls::X509::pem_until_nul(
        concat!(include_str!("../../.local/bench.pem"), "\0").as_bytes(),
    ));
    #[cfg(not(feature = "local-bench"))]
    None
}

fn client(url: &str) -> Result<EspHttpConnection> {
    ensure!(url.starts_with("https://"), "HTTPS required");
    Ok(EspHttpConnection::new(&HttpConfig {
        timeout: Some(Duration::from_secs(5)),
        follow_redirects_policy: FollowRedirectsPolicy::FollowNone,
        server_certificate: local_cert(),
        crt_bundle_attach: if local_cert().is_none() {
            Some(sys::esp_crt_bundle_attach)
        } else {
            None
        },
        ..Default::default()
    })?)
}

fn post(url: &str, token: &str, report: &serde_json::Value) -> Result<()> {
    let mut conn = client(url)?;
    let body = serde_json::to_vec(report)?;
    conn.initiate_request(
        Method::Post,
        url,
        &[
            ("Content-Type", "application/json"),
            ("Content-Length", &body.len().to_string()),
            ("Authorization", &format!("Bearer {token}")),
        ],
    )?;
    conn.write_all(&body)?;
    conn.initiate_response()?;
    ensure!(
        (200..300).contains(&conn.status()),
        "HTTP {}",
        conn.status()
    );
    Ok(())
}

pub fn run(modem: impl WifiModemPeripheral + 'static) -> Result<()> {
    let nvs = EspDefaultNvs::new(EspDefaultNvsPartition::take_with(false)?, "pump", false)?;
    #[cfg(not(feature = "local-bench"))]
    let (url, token) = {
        let mut endpoint = [0; 256];
        let mut bearer = [0; 128];
        (
            nvs.get_str("api", &mut endpoint)?
                .unwrap_or_default()
                .to_owned(),
            nvs.get_str("token", &mut bearer)?
                .unwrap_or_default()
                .to_owned(),
        )
    };
    #[cfg(feature = "local-bench")]
    let (url, token) = (
        concat!(env!("BENCH_ORIGIN"), "/api/v1/telemetry").to_owned(),
        env!("BENCH_TOKEN").to_owned(),
    );
    let (url, token) = (url.as_str(), token.as_str());
    let reporting = url.starts_with("https://")
        && token.len() >= 32
        && token.bytes().all(|c| c.is_ascii_graphic());
    if !reporting {
        usb_log!("Telemetry disabled");
    }
    let mut profiles = Vec::new();
    for (name, secret) in [("ssid", "password"), ("ssid2", "password2")] {
        let mut network = [0; 33];
        let mut pass = [0; 65];
        if let (Some(ssid), Some(password)) = (
            nvs.get_str(name, &mut network)?,
            nvs.get_str(secret, &mut pass)?,
        ) {
            profiles.push(Configuration::Client(ClientConfiguration {
                ssid: ssid.try_into().map_err(|_| anyhow!("SSID too long"))?,
                password: password
                    .try_into()
                    .map_err(|_| anyhow!("Password too long"))?,
                auth_method: AuthMethod::WPA2Personal,
                ..Default::default()
            }));
        }
    }
    ensure!(!profiles.is_empty(), "No network configured");
    let events = EspSystemEventLoop::take()?;
    let mut wifi = BlockingWifi::wrap(EspWifi::new(modem, events.clone(), None)?, events)?;
    let _clock = if reporting {
        Some(EspSntp::new_default()?)
    } else {
        None
    };
    let mut profiles = profiles.iter().cycle();
    let mut failures = 0u32;
    let mut schedule = Reporting::default();
    let mut boot = None;
    let mut started = false;
    let mut previous_pump = None;
    #[cfg(feature = "local-bench")]
    if SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
        < 1735689600
    {
        let tv = sys::timeval {
            tv_sec: env!("BUILD_EPOCH").parse()?,
            tv_usec: 0,
        };
        unsafe {
            sys::settimeofday(&tv, std::ptr::null());
        }
    }
    loop {
        thread::sleep(Duration::from_secs(1));
        if !wifi.is_up().unwrap_or(false) {
            crate::display::WIFI.store(0, Ordering::Relaxed);
            let _ = wifi.stop();
            let mut connect = || -> Result<()> {
                wifi.set_configuration(profiles.next().unwrap())?;
                wifi.start()?;
                wifi.connect()?;
                wifi.wait_netif_up()?;
                Ok(())
            };
            if let Err(e) = connect() {
                usb_log!("Wi-Fi: {e}");
                failures = failures.saturating_add(1);
                thread::sleep(Duration::from_secs(1 << failures.min(5)));
                continue;
            }
            failures = 0;
            schedule.connected();
            if let Ok(info) = wifi.wifi().sta_netif().get_ip_info() {
                usb_log!("Wi-Fi connected IP={}", info.ip);
            }
        }
        crate::display::WIFI.store(wifi.wifi().get_rssi().unwrap_or(0), Ordering::Relaxed);
        if !reporting {
            continue;
        }
        // Wait for a plausible wall clock for X.509 validation.
        if SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs()
            < 1_735_689_600
        {
            continue;
        }
        if !started {
            if let Some(origin) = url
                .strip_suffix("/api/v1/telemetry")
                .and_then(|u| u.strip_prefix("https://"))
            {
                let uri = format!("wss://{origin}/ws/device");
                let secret = token.to_owned();
                started = thread::Builder::new()
                    .name("commands".into())
                    .stack_size(24576)
                    .spawn(move || crate::commands::run(uri, secret))
                    .is_ok();
            }
        }
        let sample = snapshot();
        if !schedule.due(sample.state, sample.uptime_s)
            && !previous_pump.is_some_and(|p| p != sample.state.pump)
        {
            continue;
        }
        let Ok(ip) = wifi.wifi().sta_netif().get_ip_info() else {
            continue;
        };
        let report = Report {
            state: sample.state,
            uptime_s: sample.uptime_s,
            errors: sample.errors,
            ip: ip.ip,
            boot: *boot.get_or_insert_with(|| unsafe { sys::esp_random() }),
            reset: unsafe { sys::esp_reset_reason() as u32 },
            version: env!("CARGO_PKG_VERSION").into(),
        };
        previous_pump = Some(sample.state.pump);
        let mut payload = serde_json::to_value(report)?;
        payload["heap"] = unsafe { sys::esp_get_free_heap_size() }.into();
        payload["tft"] = crate::display::AWAKE.load(Ordering::Acquire).into();
        if let Ok(rssi) = wifi.wifi().get_rssi() {
            payload["rssi"] = rssi.into();
        }
        if let Ok(mac) = wifi.wifi().get_mac(esp_idf_svc::wifi::WifiDeviceId::Sta) {
            payload["mac"] = mac.map(|n| format!("{n:02X}")).join(":").into();
        }
        match post(url, token, &payload) {
            Ok(()) => {
                usb_log!("REST telemetry accepted");
                crate::display::REPORT.store(sample.uptime_s as u32, Ordering::Relaxed);
                schedule.success(sample.state, sample.uptime_s)
            }
            Err(e) => {
                usb_log!("Report: {e}");
                if schedule.failure(snapshot().uptime_s) {
                    let _ = wifi.disconnect();
                }
            }
        }
    }
}
