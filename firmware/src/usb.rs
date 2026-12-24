//! Local debug console. No relay, network configuration or OTA commands.
use crate::display;
use crate::snapshot;
use esp_idf_svc::sys;
use pump_panel::Press;
use std::io::Read;
use std::{
    sync::atomic::Ordering,
    thread,
    time::{Duration, Instant},
};
fn status() {
    let s = snapshot();
    usb_log!(
        "Rev D {} t={}s J7={:?} J8={:?} P1={} errors={} reset={} heap={} TFT={}",
        env!("CARGO_PKG_VERSION"),
        s.uptime_s,
        s.state.furnace,
        s.state.boiler,
        s.state.pump,
        s.errors,
        unsafe { sys::esp_reset_reason() },
        unsafe { sys::esp_get_free_heap_size() },
        if display::AWAKE.load(Ordering::Acquire) {
            "awake"
        } else {
            "asleep"
        }
    );
}

pub fn run() {
    let mut input = std::io::stdin().lock();
    let mut buf = [0; 32];
    let mut line = [0; 6];
    let mut used = 0;
    let mut last = Instant::now();
    loop {
        // ESP-IDF USB Serial/JTAG returns WouldBlock while idle. Keep a
        // bounded parser even for binary traffic and unterminated lines.
        if let Ok(n) = input.read(&mut buf) {
            for &byte in &buf[..n] {
                if matches!(byte, b'\r' | b'\n') {
                    if used <= line.len() {
                        match &line[..used] {
                            key @ (b"j10" | b"j12" | b"j10+" | b"j12+") => {
                                let action = match key {
                                    b"j10" => Press::Light,
                                    b"j12" => Press::Menu,
                                    b"j10+" => Press::Home,
                                    _ => Press::Detail,
                                };
                                match display::click(action) {
                                    Ok(text) => usb_log!("TFT OK {text}"),
                                    Err(e) => usb_log!("TFT error {e}"),
                                }
                            }
                            b"status" => status(),
                            _ => (),
                        }
                    }
                    used = 0;
                } else if used < line.len() {
                    line[used] = byte;
                    used += 1;
                } else {
                    used = line.len() + 1;
                }
            }
        }
        if last.elapsed() >= Duration::from_secs(5) {
            status();
            last = Instant::now();
        }
        thread::sleep(Duration::from_millis(40));
    }
}
