// This ESP-IDF macro expands SDK-specific cfg keys in the caller.
#[allow(unexpected_cfgs)]
mod metadata {
    esp_idf_svc::sys::esp_app_desc!(true);
}

// Detached USB must never turn a logging error into a firmware panic.
macro_rules! usb_log {
    ($($arg:tt)*) => {{
        use std::io::Write;
        let _ = writeln!(std::io::stdout().lock(), $($arg)*);
    }};
}

mod commands;
mod display;
mod network;
mod usb;

use anyhow::Result;
use esp_idf_svc::{
    hal::{
        gpio::{Output, OutputPin, PinDriver, Pull},
        onewire::OWDriver,
        peripherals::Peripherals,
    },
    ota::{EspOta, SlotState},
    sys::{self, esp},
};
use pump_control::{decode, State};
use std::{
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
    thread,
    time::{Duration, Instant},
};

#[derive(Default, Copy, Clone)]
struct Snapshot {
    state: State,
    errors: u32,
    uptime_s: u64,
}

// Single producer. Readers only copy a value, never hold the lock over I/O.
static LATEST: Mutex<Snapshot> = Mutex::new(Snapshot {
    state: State {
        furnace: None,
        boiler: None,
        pump: false,
    },
    errors: 0,
    uptime_s: 0,
});
static USB_SERVICE: AtomicBool = AtomicBool::new(false);
static UPDATE_REQUEST: AtomicBool = AtomicBool::new(false);

fn snapshot() -> Snapshot {
    *LATEST.lock().unwrap_or_else(|e| e.into_inner())
}

fn output(pin: impl OutputPin + 'static, high: bool) -> Result<PinDriver<'static, Output>> {
    // Preload the latch before enabling the output, including on warm resets.
    esp!(unsafe { sys::gpio_set_level(pin.pin() as _, high as u32) })?;
    Ok(PinDriver::output(pin)?)
}

fn convert(bus: &OWDriver<'_>) -> bool {
    bus.reset().and_then(|_| bus.write(&[0xcc, 0x44])).is_ok()
}

fn read(bus: &OWDriver<'_>, started: bool) -> Option<i16> {
    if !started {
        return None;
    }
    bus.reset().ok()?;
    bus.write(&[0xcc, 0xbe]).ok()?;
    let mut scratchpad = [0; 9];
    bus.read(&mut scratchpad).ok()?;
    decode(scratchpad)
}

fn run() -> Result<()> {
    let hw = Peripherals::take()?;
    let p = hw.pins;
    let mut relay = output(p.gpio5, true)?;
    let _spares = [
        output(p.gpio4, true)?,
        output(p.gpio6, true)?,
        output(p.gpio7, true)?,
    ];
    let _indicators = output(p.gpio15, true)?;
    let backlight = output(p.gpio13, true)?;
    let usb = PinDriver::input(p.gpio14, Pull::Floating)?;
    let menu = PinDriver::input(p.gpio21, Pull::Up)?;
    esp!(unsafe { sys::esp_task_wdt_add(std::ptr::null_mut()) })?;

    // Above the default display/network pthread priority. Sleep through conversion.
    unsafe { sys::vTaskPrioritySet(std::ptr::null_mut(), 8) };
    let furnace = OWDriver::new(p.gpio17)?;
    let boiler = OWDriver::new(p.gpio18)?;
    let slot = EspOta::new()?.get_running_slot()?;
    usb_log!("OTA running {} {:?}", slot.label, slot.state);
    let pending = slot.state == SlotState::Unverified;
    let mut verified = !pending;
    let start = Instant::now();

    if let Err(e) = thread::Builder::new()
        .name("screen".into())
        .stack_size(12_288)
        .spawn(move || {
            let result = (|| -> Result<()> {
                let spi = display::spi(hw.spi2, p.gpio9, p.gpio8, p.gpio10)?;
                let button = PinDriver::input(p.gpio16, Pull::Up)?;
                display::run(
                    spi,
                    output(p.gpio11, false)?,
                    output(p.gpio12, true)?,
                    backlight,
                    button,
                    menu,
                )
            })();
            if let Err(e) = result {
                usb_log!("TFT disabled: {e}");
            }
        })
    {
        usb_log!("Display unavailable: {e}");
    }

    if let Err(e) = thread::Builder::new()
        .name("network".into())
        .stack_size(24_576)
        .spawn(move || {
            if let Err(e) = network::run(hw.modem) {
                usb_log!("Offline: {e}");
            }
        })
    {
        usb_log!("Offline: {e}");
    }

    // Keep USB logging off the control path even with no host reading it.
    if let Err(e) = thread::Builder::new()
        .name("status".into())
        .stack_size(6144)
        .spawn(usb::run)
    {
        usb_log!("USB status unavailable: {e}");
    }

    let mut sample = Snapshot::default();
    let mut service_ticks = 0u8;
    let mut armed = false;
    loop {
        let f = convert(&furnace);
        let b = convert(&boiler);
        thread::sleep(Duration::from_millis(800));
        sample.state.update(read(&furnace, f), read(&boiler, b));
        if sample.state.furnace.is_none() || sample.state.boiler.is_none() {
            sample.errors = sample.errors.saturating_add(1);
        }
        relay.set_level((!sample.state.pump).into())?;
        sample.uptime_s = start.elapsed().as_secs();
        if let Ok(mut slot) = LATEST.try_lock() {
            *slot = sample;
        }
        esp!(unsafe { sys::esp_task_wdt_reset() })?;

        // A broken network or unplugged probes must not prevent local startup.
        if !verified && sample.uptime_s >= 30 {
            EspOta::new()?.mark_running_slot_valid()?;
            verified = true;
            usb_log!("OTA confirmed {}", slot.label);
        }
        let eligible = usb.is_high() && !sample.state.pump && verified;
        USB_SERVICE.store(eligible, Ordering::Release);
        // Service authorization always comes from the actual J12 level.
        // Remote and console events live only in the display task.
        let service_pressed = unsafe { sys::gpio_get_level(21) } == 0;
        if !service_pressed {
            armed = true;
        }
        if armed && eligible && service_pressed {
            service_ticks = service_ticks.saturating_add(1);
            if service_ticks == 6 {
                UPDATE_REQUEST.store(true, Ordering::Release);
            }
        } else {
            service_ticks = 0;
            UPDATE_REQUEST.store(false, Ordering::Release);
        }
        thread::sleep(Duration::from_millis(200));
    }
}

fn main() {
    sys::link_patches();
    if let Err(err) = run() {
        usb_log!("Control stopped: {err}");
        thread::sleep(Duration::from_secs(2));
        unsafe { sys::esp_restart() }
    }
}
