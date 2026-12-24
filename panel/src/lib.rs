//! Hardware-independent display model and strip renderer for Rev D.
mod render;
use pump_control::State;
pub use render::{render, HEIGHT, ROWS, WIDTH};
use std::collections::VecDeque;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Press {
    Light,
    Menu,
    Home,
    Detail,
}

#[derive(Clone, Copy, PartialEq, Eq, Default, Debug)]
pub enum View {
    #[default]
    Asleep,
    Dials,
    Digits,
    Hour,
    SixHours,
    Status,
    Details,
}
impl View {
    pub fn label(self) -> &'static str {
        match self {
            Self::Asleep => "Uśpiony",
            Self::Dials => "Tarcze",
            Self::Digits => "Temperatury",
            Self::Hour => "Historia 1 h",
            Self::SixHours => "Historia 6 h",
            Self::Status => "Diagnostyka",
            Self::Details => "Szczegóły",
        }
    }
}

#[derive(Default)]
struct Button {
    raw: bool,
    changed: u64,
    pressed: Option<u64>,
}
impl Button {
    // Resolve short vs long on release. Holding the button never repeats.
    fn release(&mut self, now: u64, raw: bool) -> Option<u64> {
        if raw != self.raw {
            self.raw = raw;
            self.changed = now;
        }
        if now - self.changed < 50 {
            return None;
        }
        if raw {
            self.pressed.get_or_insert(self.changed);
            None
        } else {
            self.pressed.take().map(|t| self.changed.saturating_sub(t))
        }
    }
}

#[derive(Default)]
pub struct Screen {
    pub view: View,
    until: u64,
    light: Button,
    menu: Button,
    digits: bool,
}
impl Screen {
    pub fn tick(&mut self, now: u64, light: bool, menu: bool) {
        if now >= self.until {
            self.view = View::Asleep;
        }
        let l = self.light.release(now, light);
        let m = self.menu.release(now, menu);
        if let Some(t) = l {
            self.press(now, if t >= 700 { Press::Home } else { Press::Light })
        }
        // A service hold on physical J12 must not also navigate on release.
        else if let Some(t @ 0..=4999) = m {
            self.press(now, if t >= 700 { Press::Detail } else { Press::Menu })
        }
    }
    pub fn press(&mut self, now: u64, press: Press) {
        use View::*;
        let home = if self.digits { Digits } else { Dials };
        self.view = match (self.view, press) {
            (Asleep, _) | (_, Press::Home) => home,
            (_, Press::Light) => Asleep,
            (Dials | Digits, Press::Menu) => Hour,
            (Hour | SixHours, Press::Menu) => Status,
            (Status | Details, Press::Menu) => home,
            (Dials, Press::Detail) => {
                self.digits = true;
                Digits
            }
            (Digits, Press::Detail) => {
                self.digits = false;
                Dials
            }
            (Hour, Press::Detail) => SixHours,
            (SixHours, Press::Detail) => Hour,
            (Status, Press::Detail) => Details,
            (Details, Press::Detail) => Status,
        };
        self.until = now + 60_000;
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Snapshot {
    pub state: State,
    pub uptime_s: u32,
    pub pump_since: u32,
    pub failures: u32,
    pub missing: [Option<u32>; 2],
}
impl Snapshot {
    pub fn update(&mut self, now: u32, state: State) {
        if self.state.pump != state.pump {
            self.pump_since = now;
        }
        for (i, t) in [state.furnace, state.boiler].into_iter().enumerate() {
            if t.is_some() {
                self.missing[i] = None
            } else if self.missing[i].is_none() {
                self.failures = self.failures.saturating_add(1);
                self.missing[i] = Some(now);
            }
        }
        self.state = state;
        self.uptime_s = now;
    }
}
#[derive(Clone, Copy, Debug, Default)]
pub struct Diagnostics {
    pub rssi: Option<i32>,
    pub server: bool,
    pub report_age: Option<u32>,
    pub version: &'static str,
    pub reset: &'static str,
}

const MISSING: i16 = i16::MIN;
#[derive(Clone, Copy)]
struct Point {
    at: u32,
    values: [i16; 2],
    pump: bool,
}
#[derive(Default)]
pub struct History(VecDeque<Point>);
impl History {
    pub fn record(&mut self, at: u32, state: State) {
        // Keep the most recent value in each 30 s time bucket. A failed
        // read breaks the trace for this bucket even if the probe recovers.
        let mut values = [
            state.furnace.unwrap_or(MISSING),
            state.boiler.unwrap_or(MISSING),
        ];
        if let Some(last) = self.0.back_mut().filter(|p| p.at / 30 == at / 30) {
            for (prev, next) in last.values.iter().zip(values.iter_mut()) {
                if *prev == MISSING {
                    *next = MISSING
                }
            }
            last.at = at;
            last.values = values;
            last.pump |= state.pump;
            return;
        }
        if self.0.is_empty() {
            self.0.reserve_exact(721);
        }
        if self.0.len() == 721 {
            self.0.pop_front();
        }
        self.0.push_back(Point {
            at,
            values,
            pump: state.pump,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn button_and_idle() {
        let mut s = Screen::default();
        for (t, down) in [(0, true), (20, false), (40, true), (100, true), (200, true)] {
            s.tick(t, down, false);
            assert_eq!(s.view, View::Asleep);
        }
        s.tick(210, false, false);
        s.tick(270, false, false);
        assert_eq!(s.view, View::Dials);
        s.tick(1000, false, true);
        s.tick(1060, false, true);
        s.tick(1200, false, false);
        s.tick(1250, false, false);
        assert_eq!(s.view, View::Hour);
        s.tick(61249, false, false);
        assert_eq!(s.view, View::Hour);
        s.tick(61250, false, false);
        assert_eq!(s.view, View::Asleep);
    }
    #[test]
    fn menu_and_holds() {
        let mut s = Screen::default();
        for (i, (press, view)) in [
            (Press::Menu, View::Dials),
            (Press::Detail, View::Digits),
            (Press::Menu, View::Hour),
            (Press::Detail, View::SixHours),
            (Press::Menu, View::Status),
            (Press::Detail, View::Details),
            (Press::Menu, View::Digits),
            (Press::Light, View::Asleep),
            (Press::Light, View::Digits),
        ]
        .into_iter()
        .enumerate()
        {
            s.press(i as u64 * 100, press);
            assert_eq!(s.view, view);
        }
        for (t, d) in [(1000, true), (1100, true), (7200, false), (7300, false)] {
            s.tick(t, false, d)
        }
        assert_eq!(s.view, View::Digits);
        for (t, d) in [(8000, true), (8060, true), (8900, false), (9000, false)] {
            s.tick(t, false, d)
        }
        assert_eq!(s.view, View::Dials);
    }
    #[test]
    fn faults_are_per_probe_and_history_is_bounded() {
        let mut s = Snapshot::default();
        let mut h = History::default();
        for t in 0..30000 {
            s.update(t, State::default());
            h.record(t, s.state);
        }
        assert_eq!(s.failures, 2);
        assert_eq!(h.0.len(), 721);
        s.update(
            30000,
            State {
                furnace: Some(600),
                boiler: None,
                pump: true,
            },
        );
        s.update(
            30001,
            State {
                furnace: None,
                boiler: None,
                pump: true,
            },
        );
        assert_eq!(s.failures, 3);
        assert_eq!(s.pump_since, 30000);
        assert_eq!(s.missing, [Some(30001), Some(0)]);
    }
}
