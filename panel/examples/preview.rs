// Render sample frames using exactly the device rasterizer, as raw RGB files.
use pump_control::State;
use pump_panel::{render, Diagnostics, History, Snapshot, View, ROWS, WIDTH};
fn main() {
    let mut hist = History::default();
    let mut s = Snapshot::default();
    for i in 0..=720 {
        let t = (i as f32 - 720.) / 120.;
        let f = 51.8 + 7.5 * (t * 9.5 + 1.1).sin() + 1.7 * (t * 21.).sin();
        let b = 46.5 + 2.1 * (t * 8. + 0.34).sin();
        let mut state = s.state;
        state.update(
            Some((f * 16.).round() as i16),
            Some((b * 16.).round() as i16),
        );
        hist.record(i * 30, state);
        s.update(i * 30, state);
    }
    let d = Diagnostics {
        rssi: Some(-58),
        server: true,
        report_age: Some(12),
        version: "2.2.0",
        reset: "Zasilanie",
    };
    for (tag, ss) in [
        ("ok", s),
        ("missing", {
            let mut s = Snapshot::default();
            s.update(0, State::default());
            s.update(41, State::default());
            s
        }),
    ] {
        let blank = History::default();
        for view in [
            View::Dials,
            View::Digits,
            View::Hour,
            View::SixHours,
            View::Status,
            View::Details,
        ] {
            let mut frame = vec![];
            render(
                view,
                &ss,
                d,
                if tag == "ok" { &hist } else { &blank },
                [ss.state.furnace, ss.state.boiler],
                &mut vec![0; WIDTH * ROWS],
                |_, data| {
                    for c in data {
                        frame.extend_from_slice(&[
                            ((c >> 11) * 255 / 31) as u8,
                            (((c >> 5) & 63) * 255 / 63) as u8,
                            ((c & 31) * 255 / 31) as u8,
                        ])
                    }
                    Ok::<(), ()>(())
                },
            )
            .unwrap();
            std::fs::write(format!("target/{view:?}-{tag}.rgb"), frame).unwrap()
        }
    }
}
