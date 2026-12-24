//! Shared contract. Temperatures on the wire and in the control loop are
//! signed DS18B20 counts (1/16 °C), never rounded display values.
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct State {
    pub furnace: Option<i16>,
    pub boiler: Option<i16>,
    pub pump: bool,
}

impl State {
    pub fn valid(&self) -> bool {
        [self.furnace, self.boiler]
            .into_iter()
            .flatten()
            .all(in_range)
    }

    pub fn update(&mut self, furnace: Option<i16>, boiler: Option<i16>) {
        self.furnace = furnace.filter(|&t| in_range(t));
        self.boiler = boiler.filter(|&t| in_range(t));
        // Preserve the last command on either sensor error, even if the other
        // probe is outside the working range. This is the original policy.
        if let (Some(f), Some(b)) = (self.furnace, self.boiler) {
            if f <= 25 * 16 || f >= 90 * 16 || f - b <= -8 {
                self.pump = false;
            } else if f - b >= 16 {
                self.pump = true;
            }
        }
    }
}

fn in_range(raw: i16) -> bool {
    (-55 * 16..=125 * 16).contains(&raw)
}

pub fn decode(bytes: [u8; 9]) -> Option<i16> {
    let mut crc = 0u8;
    for byte in bytes {
        crc ^= byte;
        for _ in 0..8 {
            crc = (crc >> 1) ^ if crc & 1 == 1 { 0x8c } else { 0 };
        }
    }
    let raw = i16::from_le_bytes([bytes[0], bytes[1]]);
    // A bus held low also has a zero CRC. Require DS18B20 config bits.
    (crc == 0 && bytes[4] & 0x9f == 0x1f && in_range(raw)).then_some(raw)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Report {
    pub state: State,
    pub boot: u32,
    pub uptime_s: u64,
    pub errors: u32,
    pub reset: u32,
    pub version: String,
    pub ip: std::net::Ipv4Addr,
}

#[derive(Debug, Clone, Serialize)]
pub struct Sample {
    pub at: i64,
    pub report: Report,
}

pub const STALE_SECS: i64 = 150;

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn exact_boundaries_and_hysteresis() {
        for initial in [false, true] {
            for f in [399, 400, 401, 960, 1439, 1440, 1441] {
                for d in -24..=24 {
                    let mut s = State {
                        pump: initial,
                        ..State::default()
                    };
                    s.update(Some(f), Some(f - d));
                    let expected = (401..1440).contains(&f) && (d >= 16 || initial && d > -8);
                    assert_eq!(s.pump, expected, "initial={initial} f={f} delta={d}");
                }
            }
        }
    }

    #[test]
    fn failed_sensor_holds_state_until_recovery() {
        let mut s = State::default();
        s.update(None, None);
        assert!(!s.pump);
        s.update(Some(960), Some(900));
        for (f, b) in [
            (None, Some(999)),
            (Some(0), None),
            (Some(-2032), Some(1000)),
        ] {
            s.update(f, b);
            assert!(s.pump);
            assert!(s.furnace.is_none() || s.boiler.is_none());
        }
        s.update(Some(800), Some(808));
        assert!(!s.pump);
    }

    #[test]
    fn scratchpad_crc_and_stuck_line() {
        let mut bytes = [0x50, 0x05, 0x4b, 0x46, 0x7f, 0xff, 0x0c, 0x10, 0x1c];
        assert_eq!(decode(bytes), Some(85 * 16));
        bytes[1] ^= 1;
        assert_eq!(decode(bytes), None);
        assert_eq!(decode([0; 9]), None);
        assert_eq!(decode([255; 9]), None);
    }
}

/// Only the newest state matters after a network outage. Rate limit failed
/// attempts too, but do not postpone a heartbeat forever due to an old retry.
#[derive(Default)]
pub struct Reporting {
    acknowledged: Option<(State, u64)>,
    next: u64,
    failures: u32,
}
impl Reporting {
    pub fn connected(&mut self) {
        self.acknowledged = None;
    }
    pub fn due(&self, sample: State, now: u64) -> bool {
        now > 0
            && now >= self.next
            && !self
                .acknowledged
                .is_some_and(|(s, t)| s == sample && now.saturating_sub(t) < 60)
    }
    pub fn success(&mut self, sample: State, now: u64) {
        self.acknowledged = Some((sample, now));
        self.failures = 0;
        self.next = now + 5;
    }
    pub fn failure(&mut self, now: u64) -> bool {
        self.failures = self.failures.saturating_add(1);
        self.next = now + (1u64 << self.failures.min(6)).max(5);
        self.failures.is_multiple_of(3)
    }
}

#[cfg(test)]
mod reporting_tests {
    use super::*;
    #[test]
    fn report_changes_heartbeat_and_reconnect() {
        let mut r = Reporting::default();
        let mut state = State::default();
        assert!(!r.due(state, 0));
        assert!(r.due(state, 1));
        r.success(state, 1);
        assert!(!r.due(state, 60));
        assert!(r.due(state, 61));
        r.success(state, 61);
        state.update(Some(700), Some(650));
        assert!(!r.due(state, 65));
        assert!(r.due(state, 66));
        assert!(!r.failure(66));
        assert!(!r.failure(71));
        assert!(r.failure(76));
        r.connected();
        state.update(None, None);
        assert!(!r.due(state, 83));
        assert!(r.due(state, 84));
        assert!(state.pump);
    }
}
