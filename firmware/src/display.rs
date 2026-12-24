use crate::snapshot;
use anyhow::{anyhow, Result};
use embedded_graphics::pixelcolor::{raw::RawU16, Rgb565};
use esp_idf_svc::hal::{
    delay::FreeRtos,
    gpio::{AnyInputPin, Input, Output, OutputPin, PinDriver},
    spi::{config::Config, SpiDeviceDriver, SpiDriver, SPI2},
    units::Hertz,
};
use mipidsi::{
    interface::SpiInterface,
    models::ILI9341Rgb565,
    options::{ColorOrder, Orientation, Rotation},
    Builder,
};
use pump_panel::{
    render, Diagnostics, History, Press, Screen, Snapshot, View, HEIGHT, ROWS, WIDTH,
};
use std::sync::{
    atomic::{AtomicBool, AtomicI32, AtomicU32, Ordering},
    mpsc::{sync_channel, SyncSender},
    OnceLock,
};
use std::{
    thread,
    time::{Duration, Instant},
};

type Spi = SpiDeviceDriver<'static, SpiDriver<'static>>;
type Out = PinDriver<'static, Output>;

pub fn spi(
    bus: SPI2<'static>,
    clk: impl OutputPin + 'static,
    data: impl OutputPin + 'static,
    cs: impl OutputPin + 'static,
) -> Result<Spi> {
    // MISO absent. GPIO13 belongs exclusively to the light switch.
    Ok(SpiDeviceDriver::new_single(
        bus,
        clk,
        data,
        None::<AnyInputPin>,
        Some(cs),
        &Default::default(),
        &Config::new().baudrate(Hertz(20_000_000)),
    )?)
}

pub static WIFI: AtomicI32 = AtomicI32::new(0);
pub static SERVER: AtomicBool = AtomicBool::new(false);
pub static REPORT: AtomicU32 = AtomicU32::new(u32::MAX);
pub static AWAKE: AtomicBool = AtomicBool::new(false);

struct Request {
    press: Press,
    ack: SyncSender<View>,
    sent: Instant,
}
static KEYS: OnceLock<SyncSender<Request>> = OnceLock::new();

pub fn click(press: Press) -> Result<&'static str> {
    let (ack, result) = sync_channel(1);
    KEYS.get()
        .ok_or_else(|| anyhow!("Ekran niedostępny"))?
        .try_send(Request {
            press,
            ack,
            sent: Instant::now(),
        })
        .map_err(|_| anyhow!("Ekran zajęty"))?;
    let view = result.recv_timeout(Duration::from_secs(2))?;
    Ok(view.label())
}

fn diagnostics(now: u32) -> Diagnostics {
    let signal = WIFI.load(Ordering::Relaxed);
    let age = now.checked_sub(REPORT.load(Ordering::Relaxed));
    Diagnostics {
        rssi: (signal < 0).then_some(signal),
        server: signal < 0 && SERVER.load(Ordering::Relaxed),
        report_age: age,
        version: env!("CARGO_PKG_VERSION"),
        reset: match unsafe { esp_idf_svc::sys::esp_reset_reason() } {
            1 => "Zasilanie",
            2 => "Reset",
            3 => "Program",
            4 => "Błąd programu",
            5..=7 => "Watchdog",
            8 => "Wybudzenie",
            9 => "Spadek napięcia",
            11 => "USB",
            _ => "Inny",
        },
    }
}

pub fn run(
    spi: Spi,
    dc: Out,
    reset: Out,
    mut light: Out,
    button: PinDriver<'static, Input>,
    menu: PinDriver<'static, Input>,
) -> Result<()> {
    let mut buffer = [0; 1024];
    let mut d = Builder::new(ILI9341Rgb565, SpiInterface::new(spi, dc, &mut buffer))
        .reset_pin(reset)
        .orientation(Orientation::new().flip_horizontal().rotate(Rotation::Deg90))
        .color_order(ColorOrder::Bgr)
        .init(&mut FreeRtos)
        .map_err(|e| anyhow!("{e:?}"))?;
    let mut screen = Screen::default();
    let mut history = History::default();
    let mut sample = Snapshot::default();
    let mut last_time = None;
    let mut pixels = vec![0; WIDTH * ROWS];
    let mut hashes = [None; HEIGHT / ROWS];
    let mut previous = View::Asleep;
    let mut hands = [None; 2];
    let start = Instant::now();
    d.sleep(&mut FreeRtos).map_err(|e| anyhow!("{e:?}"))?;
    let (sender, events) = sync_channel::<Request>(4);
    KEYS.set(sender).map_err(|_| anyhow!("Duplicate display"))?;
    usb_log!("TFT asleep");
    loop {
        let now = start.elapsed().as_millis() as u64;
        let s = snapshot();
        let fresh = last_time != Some(s.uptime_s);
        if fresh && (s.uptime_s > 0 || s.errors > 0 || s.state.furnace.is_some()) {
            let at = s.uptime_s as u32;
            sample.update(at, s.state);
            history.record(at, s.state);
            last_time = Some(s.uptime_s);
        }
        screen.tick(now, button.is_low(), menu.is_low());
        let event = events
            .try_recv()
            .ok()
            .filter(|e| e.sent.elapsed() < Duration::from_secs(1));
        if let Some(e) = &event {
            screen.press(now, e.press)
        }
        let changed = previous != screen.view;
        let target = [s.state.furnace, s.state.boiler];
        if screen.view == View::Asleep {
            if changed {
                light.set_high()?;
                AWAKE.store(false, Ordering::Release);
                d.sleep(&mut FreeRtos).map_err(|e| anyhow!("{e:?}"))?;
            }
        } else if changed || fresh || hands != target {
            if previous == View::Asleep {
                d.wake(&mut FreeRtos).map_err(|e| anyhow!("{e:?}"))?;
                hashes.fill(None);
            }
            // Only interpolate between two valid readings. Never invent
            // values during startup, after a fault or in the numeric labels.
            for (p, n) in hands.iter_mut().zip(target) {
                *p = match (*p, n) {
                    (Some(a), Some(b)) if screen.view == View::Dials && !changed => {
                        let delta: i16 = b - a;
                        Some(if delta.abs() < 5 { b } else { a + delta / 2 })
                    }
                    _ => n,
                }
            }
            let diag = diagnostics(sample.uptime_s);
            render(
                screen.view,
                &sample,
                diag,
                &history,
                hands,
                &mut pixels,
                |top, band| {
                    let cached = &mut hashes[top as usize / ROWS];
                    let key = band.iter().fold(0x811c9dc5u32, |h, p| {
                        (h ^ u32::from(*p)).wrapping_mul(0x01000193)
                    });
                    if *cached != Some(key) {
                        d.set_pixels(
                            0,
                            top,
                            WIDTH as u16 - 1,
                            top + ROWS as u16 - 1,
                            band.iter().map(|&px| Rgb565::from(RawU16::new(px))),
                        )
                        .map_err(|e| anyhow!("{e:?}"))?;
                        *cached = Some(key);
                    }
                    Ok::<(), anyhow::Error>(())
                },
            )?;
            if previous == View::Asleep {
                light.set_low()?;
                AWAKE.store(true, Ordering::Release);
            }
        }
        if changed {
            usb_log!("TFT {}", screen.view.label());
        }
        previous = screen.view;
        if let Some(e) = event {
            let _ = e.ack.try_send(screen.view);
        }
        thread::sleep(Duration::from_millis(18));
    }
}
