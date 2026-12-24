use crate::{Diagnostics, History, Snapshot, View, MISSING};
use std::sync::LazyLock;
pub const WIDTH: usize = 320;
pub const HEIGHT: usize = 240;
pub const ROWS: usize = 16;
type Color = u16;
const fn rgb(c: u32) -> Color {
    (((c >> 8) & 0xf800) | ((c >> 5) & 0x7e0) | ((c >> 3) & 0x1f)) as u16
}
const BG: Color = rgb(0x080d12);
const INK: Color = rgb(0xf6fafc);
const MUTED: Color = rgb(0xa5b3c1);
const TRACK: Color = rgb(0x293744);
const HOT: Color = rgb(0xff8444);
const COLD: Color = rgb(0x54bbff);
const OK: Color = rgb(0x52e5ac);
const WARN: Color = rgb(0xffc55e);
const FOOT: Color = rgb(0x101922);
const ALERT: Color = rgb(0x392c14);

// The atlas is immutable and lives in flash. Index offsets once, without
// a full 150 KiB framebuffer competing with Wi-Fi and TLS.
const DATA: &[u8] = include_bytes!("../assets/face.dat");
fn word(data: &[u8]) -> usize {
    u16::from_le_bytes([data[0], data[1]]) as usize
}
#[derive(Default, Clone, Copy)]
struct Font {
    table: &'static [u8],
    pixels: &'static [u8],
}
impl Font {
    fn glyph(&self, c: char) -> &'static [u8] {
        self.table
            .chunks_exact(9)
            .find(|g| word(g) == c as usize)
            .unwrap_or(&self.table[..9])
    }
}
struct Atlas {
    fonts: [Font; 6],
    ring: [&'static [u8]; 133],
    hand: &'static [u8],
}
static ART: LazyLock<Atlas> = LazyLock::new(|| {
    let mut data = DATA;
    let fonts = std::array::from_fn(|_| {
        let n = word(data) * 9;
        let table = &data[2..2 + n];
        data = &data[2 + n..];
        let len = word(data);
        let pixels = &data[2..2 + len];
        data = &data[2 + len..];
        Font { table, pixels }
    });
    let ring = std::array::from_fn(|_| {
        let n = data[0] as usize * 3;
        let row = &data[1..1 + n];
        data = &data[1 + n..];
        row
    });
    Atlas {
        fonts,
        ring,
        hand: data,
    }
});
#[derive(Clone, Copy)]
enum Align {
    Left,
    Middle,
    Right,
}
use Align::*;
struct Strip<'a> {
    top: i32,
    pixels: &'a mut [Color],
}
impl Strip<'_> {
    fn visible(&self, y: i32) -> bool {
        (self.top..self.top + ROWS as i32).contains(&y)
    }
    fn put(&mut self, x: i32, y: i32, c: Color) {
        if (0..320).contains(&x) && self.visible(y) {
            self.pixels[(y - self.top) as usize * WIDTH + x as usize] = c
        }
    }
    fn blend(&mut self, x: i32, y: i32, c: Color, alpha: u32) {
        if !(0..320).contains(&x) || !self.visible(y) || alpha == 0 {
            return;
        }
        let p = &mut self.pixels[(y - self.top) as usize * WIDTH + x as usize];
        if alpha == 255 {
            *p = c;
            return;
        }
        let mix = |mask: u32| {
            (((u32::from(c) & mask) * alpha + (u32::from(*p) & mask) * (255 - alpha)) / 255) & mask
        };
        *p = (mix(0xf800) | mix(0x7e0) | mix(0x1f)) as u16;
    }
    fn rect(&mut self, x: i32, y: i32, w: i32, h: i32, c: Color) {
        let left = x.clamp(0, 320) as usize;
        let right = (x + w).clamp(0, 320) as usize;
        for row in y.max(self.top)..(y + h).min(self.top + ROWS as i32) {
            let start = (row - self.top) as usize * WIDTH;
            self.pixels[start + left..start + right].fill(c)
        }
    }
    fn dot(&mut self, x: i32, y: i32, r: i32, c: Color) {
        if y + r < self.top || y - r >= self.top + ROWS as i32 {
            return;
        }
        for v in -r..=r {
            for u in -r..=r {
                if u * u + v * v <= r * r {
                    self.put(x + u, y + v, c)
                }
            }
        }
    }
    fn line(&mut self, from: (i32, i32), to: (i32, i32), r: i32, c: Color) {
        let (x, y) = from;
        let (ex, ey) = to;
        if y.max(ey) + r < self.top || y.min(ey) - r >= self.top + ROWS as i32 {
            return;
        }
        let n = (x - ex).abs().max((y - ey).abs()).max(1);
        for i in 0..=n {
            self.dot(x + (ex - x) * i / n, y + (ey - y) * i / n, r, c);
        }
    }
    fn text(&mut self, x: i32, y: i32, align: Align, size: usize, c: Color, s: &str) {
        let max_height = [16, 19, 21, 30, 44, 58][size];
        if y + 12 < self.top || y - max_height >= self.top + ROWS as i32 {
            return;
        }
        let f = ART.fonts[size];
        let gap = [0, 0, 0, -1, -1, -2][size];
        let width = s.chars().map(|ch| f.glyph(ch)[2] as i32 + gap).sum::<i32>() - gap;
        let mut cursor = x - match align {
            Left => 0,
            Middle => width / 2,
            Right => width,
        };
        for ch in s.chars() {
            let g = f.glyph(ch);
            let gx = cursor + g[3] as i8 as i32;
            let gy = y + g[4] as i8 as i32;
            let w = g[5] as usize;
            let stride = w.div_ceil(2);
            let offset = word(&g[7..]);
            for row in gy.max(self.top)..(gy + g[6] as i32).min(self.top + ROWS as i32) {
                let base = offset + (row - gy) as usize * stride;
                for u in 0..w {
                    let a = (f.pixels[base + u / 2] >> ((u % 2) * 4)) & 15;
                    self.blend(gx + u as i32, row, c, a as u32 * 17)
                }
            }
            cursor += g[2] as i32 + gap;
        }
    }
    fn label(&mut self, cx: i32, hot: bool) {
        let x = cx - if hot { 32 } else { 42 };
        let col = if hot { HOT } else { COLD };
        self.text(
            x + 22,
            22,
            Left,
            2,
            INK,
            if hot { "Piec" } else { "Bojler" },
        );
        let widths = [0, 1, 1, 2, 2, 3, 4, 4, 5, 6, 6, 7, 7, 7, 7, 6, 6, 5, 3];
        for (i, w) in widths.into_iter().enumerate() {
            self.rect(x + 7 - w, 6 + i as i32, w * 2 + 1, 1, col)
        }
        if hot {
            self.dot(x + 8, 21, 3, BG);
            self.line((x + 8, 16), (x + 8, 20), 1, BG);
            self.line((x + 12, 11), (x + 13, 15), 1, HOT);
        } else {
            self.line((x + 3, 18), (x + 5, 21), 0, INK);
        }
    }
    fn dial(&mut self, cx: i32, val: Option<i16>, color: Color) {
        let level = val
            .map(|v| ((v as i32 * 250 + 800) / 1600).clamp(0, 250))
            .unwrap_or(-1);
        for y in self.top.max(33)..(self.top + ROWS as i32).min(166) {
            for pixel in ART.ring[(y - 33) as usize].chunks_exact(3) {
                let lit = level > 0 && pixel[1] as i32 <= level;
                self.blend(
                    cx + pixel[0] as i32 - 66,
                    y,
                    if lit { color } else { TRACK },
                    pixel[2] as u32,
                )
            }
        }
        let pos = |n: i32, r: i32| {
            let p = &ART.hand[n as usize * 2..];
            let at = |b: u8| (b as i8 as i32 * r + 60).div_euclid(120);
            (cx + at(p[0]), 99 + at(p[1]))
        };
        for j in 0..=20 {
            let n = (j * 250 + 10) / 20;
            let major = j % 5 == 0;
            self.line(
                pos(n, if major { 48 } else { 52 }),
                pos(n, 55),
                if major { 1 } else { 0 },
                if n <= level { color } else { MUTED },
            );
        }
        if level >= 0 {
            self.line(pos(level, 56), pos(level, 69), 3, BG);
            self.line(pos(level, 56), pos(level, 69), 1, INK);
        }
        for (x, y, t) in [(cx - 48, 161, "0"), (cx, 63, "50"), (cx + 48, 161, "100")] {
            self.text(x, y, Middle, 0, MUTED, t)
        }
    }
}

fn temp(raw: Option<i16>) -> String {
    raw.map(|v| {
        let tenths = (i32::from(v).abs() * 10 + 8) / 16;
        format!(
            "{}{},{}",
            if v < 0 { "−" } else { "" },
            tenths / 10,
            tenths % 10
        )
    })
    .unwrap_or_else(|| "—".into())
}
fn elapsed(sec: u32) -> String {
    match sec {
        0..=59 => format!("{sec} s"),
        60..=3599 => format!("{} min", sec / 60),
        3600..=86399 => format!("{} h {} min", sec / 3600, sec % 3600 / 60),
        _ => format!("{} d {} h", sec / 86400, sec % 86400 / 3600),
    }
}
fn fault(s: &Snapshot) -> Option<&'static str> {
    match (s.state.furnace, s.state.boiler) {
        (None, None) => Some("Brak obu czujników"),
        (None, _) => Some("J7 · Brak odczytu pieca"),
        (_, None) => Some("J8 · Brak odczytu bojlera"),
        _ => None,
    }
}

fn home(
    b: &mut Strip<'_>,
    s: &Snapshot,
    diag: Diagnostics,
    digits: bool,
    history: &History,
    animated: [Option<i16>; 2],
) {
    let values = [s.state.furnace, s.state.boiler];
    if b.top < 174 {
        for (i, cx) in [80, 240].into_iter().enumerate() {
            let color = if i == 0 { HOT } else { COLD };
            let v = values[i];
            b.label(cx, i == 0);
            let txt = temp(v);
            let long = txt.chars().count() > 4;
            if digits {
                b.text(
                    cx,
                    95,
                    Middle,
                    if long { 4 } else { 5 },
                    if v.is_some() { color } else { WARN },
                    &txt,
                );
                if b.top >= 112 {
                    trace(
                        b,
                        history,
                        i,
                        3600,
                        cx - 60,
                        128,
                        120,
                        31,
                        bounds(history, 3600),
                        color,
                    );
                }
            } else {
                b.dial(cx, animated[i], color);
                b.text(
                    cx,
                    111,
                    Middle,
                    if long { 3 } else { 4 },
                    if v.is_some() { INK } else { WARN },
                    &txt,
                );
            }
            b.text(
                cx,
                if digits { 117 } else { 135 },
                Middle,
                0,
                if v.is_none() { WARN } else { MUTED },
                if v.is_none() { "BRAK" } else { "°C" },
            );
        }
        if digits {
            b.rect(159, 12, 1, 147, TRACK);
        }
    }
    if b.top + (ROWS as i32) <= 174 {
        return;
    }
    let pump = s.state.pump;
    let col = if pump { OK } else { MUTED };
    let status = if pump {
        "P1 włączone"
    } else {
        "P1 wyłączone"
    };
    let age = format!("od {}", elapsed(s.uptime_s.saturating_sub(s.pump_since)));
    b.rect(0, 174, 320, 66, FOOT);
    b.rect(0, 174, 320, 1, TRACK);
    if let Some(alert) = fault(s).or_else(|| {
        diag.rssi
            .is_none()
            .then_some("Brak Wi-Fi · sterowanie lokalne")
    }) {
        b.rect(0, 174, 320, 29, ALERT);
        b.text(12, 194, Left, 1, WARN, alert);
        b.text(
            12,
            227,
            Left,
            1,
            col,
            if pump && fault(s).is_some() {
                "P1 nadal włączone"
            } else {
                status
            },
        );
        b.text(308, 227, Right, 1, INK, &age);
    } else if let [Some(f), Some(t)] = values {
        b.text(14, 195, Left, 0, MUTED, "Różnica");
        let delta = format!("{}{}°", if f > t { "+" } else { "" }, temp(Some(f - t)));
        b.text(
            13,
            226,
            Left,
            if delta.chars().count() > 6 { 2 } else { 3 },
            INK,
            &delta,
        );
        b.rect(129, 185, 1, 44, TRACK);
        b.dot(148, 192, 4, col);
        b.text(160, 198, Left, 1, col, status);
        b.text(144, 223, Left, 1, INK, &age);
    }
}

fn bounds(h: &History, window: u32) -> (i32, i32) {
    let end = h.0.back().map(|p| p.at).unwrap_or_default();
    let mut lo = i32::MAX;
    let mut hi = i32::MIN;
    for p in h.0.iter().rev().take_while(|p| end - p.at <= window) {
        for v in p.values.into_iter().filter(|v| *v != MISSING) {
            lo = lo.min(i32::from(v));
            hi = hi.max(i32::from(v));
        }
    }
    if lo > hi {
        return (0, 0);
    }
    let start = (lo - 16).div_euclid(80) * 80;
    (start, start + ((hi + 16 - start + 159) / 160).max(1) * 160)
}

#[allow(clippy::too_many_arguments)]
fn trace(
    b: &mut Strip<'_>,
    history: &History,
    index: usize,
    window: u32,
    x: i32,
    y: i32,
    w: i32,
    h: i32,
    scale: (i32, i32),
    col: Color,
) {
    let Some(last) = history.0.back() else { return };
    if b.top > y + h + 2 || b.top + (ROWS as i32) < y - 2 || scale.0 == scale.1 {
        return;
    }
    let mut previous: Option<(u32, i32, i32)> = None;
    for p in history
        .0
        .iter()
        .rev()
        .take_while(|p| last.at - p.at <= window)
    {
        let t = p.values[index];
        if t == MISSING {
            previous = None;
            continue;
        }
        let px = x - ((last.at - p.at) as i32 * w / window as i32) + w;
        let py = y + h - ((i32::from(t) - scale.0) * h / (scale.1 - scale.0)).clamp(0, h);
        let r = if w > 200 { 1 } else { 0 };
        if let Some((_, x0, y0)) = previous.filter(|(at, _, _)| *at - p.at <= 60) {
            b.line((px, py), (x0, y0), r, col)
        } else {
            b.dot(px, py, r + 1, col)
        }
        previous = Some((p.at, px, py));
    }
}

fn chart(b: &mut Strip<'_>, s: &Snapshot, history: &History, window: u32, scale: (i32, i32)) {
    b.text(
        13,
        23,
        Left,
        2,
        INK,
        if window == 3600 {
            "Ostatnia godzina"
        } else {
            "Ostatnie 6 godzin"
        },
    );
    b.text(306, 23, Right, 1, MUTED, "°C");
    for (i, (v, name, c)) in [
        (s.state.furnace, "Piec", HOT),
        (s.state.boiler, "Bojler", COLD),
    ]
    .into_iter()
    .enumerate()
    {
        let label = if v.is_some() {
            format!("{name}  {}°", temp(v))
        } else {
            format!("{name}  —")
        };
        b.text(
            if i == 0 { 13 } else { 306 },
            49,
            if i == 0 { Left } else { Right },
            1,
            if v.is_some() { c } else { WARN },
            &label,
        )
    }
    if scale.0 == scale.1 {
        b.text(160, 105, Middle, 1, MUTED, "Brak pomiarów temperatury");
        b.text(
            160,
            129,
            Middle,
            0,
            WARN,
            fault(s).unwrap_or("Zbieranie danych"),
        );
    } else {
        for j in 0..3 {
            let y = 68 + 47 * j;
            b.text(
                29,
                y + 4,
                Right,
                0,
                MUTED,
                &((scale.1 - (scale.1 - scale.0) * j / 2) / 16).to_string(),
            );
            b.rect(36, y, 268, 1, TRACK)
        }
        for (i, c) in [HOT, COLD].into_iter().enumerate() {
            trace(b, history, i, window, 36, 68, 268, 94, scale, c)
        }
    }
    b.text(10, 190, Left, 0, MUTED, "P1");
    b.rect(36, 180, 268, 9, TRACK);
    if b.visible(180) || b.visible(188) {
        if let Some(last) = history.0.back() {
            for p in history
                .0
                .iter()
                .rev()
                .take_while(|p| last.at - p.at < window)
            {
                if p.pump {
                    let right =
                        304 - (last.at.saturating_sub((p.at / 30 + 1) * 30) * 268 / window) as i32;
                    let age = last.at - p.at + p.at % 30;
                    let left = (304 - (age * 268 / window) as i32).max(36);
                    b.rect(left, 180, (right - left).max(1), 9, OK)
                }
            }
        }
    }
    b.text(
        36,
        217,
        Left,
        0,
        MUTED,
        if window == 3600 {
            "−60 min"
        } else {
            "−6 h"
        },
    );
    b.text(
        170,
        217,
        Middle,
        0,
        MUTED,
        if window == 3600 {
            "−30 min"
        } else {
            "−3 h"
        },
    );
    b.text(304, 217, Right, 0, MUTED, "teraz");
}

fn diag(b: &mut Strip<'_>, s: &Snapshot, d: Diagnostics, details: bool) {
    b.text(
        14,
        27,
        Left,
        2,
        INK,
        if details {
            "Szczegóły"
        } else {
            "Stan sterownika"
        },
    );
    let (bars, quality) = match d.rssi {
        Some(-55..) => (4, "Bardzo dobry"),
        Some(-67..) => (3, "Dobry sygnał"),
        Some(-76..) => (2, "Średni sygnał"),
        Some(_) => (1, "Słaby sygnał"),
        None => (0, "Brak sieci"),
    };
    for i in 0..4 {
        let h = 5 + 4 * i;
        b.rect(
            272 + i * 9,
            28 - h,
            6,
            h,
            if i >= bars {
                TRACK
            } else if bars == 1 {
                WARN
            } else {
                OK
            },
        );
    }
    for i in 0..5 {
        let y = 41 + i * 39;
        b.rect(14, y, 292, 1, TRACK);
        if b.top > y + 32 || b.top + (ROWS as i32) <= y + 6 {
            continue;
        }
        let (key, value, color): (&str, String, Color) = match (details, i) {
            (false, 0) => ("Wi-Fi", quality.into(), if bars < 2 { WARN } else { OK }),
            (false, 1) => (
                "Serwer",
                if d.server {
                    "Połączony"
                } else {
                    "Brak połączenia"
                }
                .into(),
                if d.server { OK } else { WARN },
            ),
            (false, 2) => match s.missing {
                [None, None] => ("Czujniki", "Oba działają".into(), OK),
                [Some(_), Some(_)] => ("Czujniki", "Brak obu".into(), WARN),
                [Some(_), None] => ("Czujniki", "Brak pieca".into(), WARN),
                _ => ("Czujniki", "Brak bojlera".into(), WARN),
            },
            (false, 3) => (
                "Przerwy odczytu",
                format!("{} od startu", s.failures),
                if s.failures > 0 { WARN } else { INK },
            ),
            (false, _) => ("Czas pracy", elapsed(s.uptime_s), INK),
            (true, 0) => ("Ostatni start", d.reset.into(), INK),
            (true, 1) => ("Wersja", d.version.into(), INK),
            (true, 2 | 3) => {
                let key = if i == 2 { "Piec · J7" } else { "Bojler · J8" };
                if let Some(at) = s.missing[(i - 2) as usize] {
                    (key, format!("Brak od {}", elapsed(s.uptime_s - at)), WARN)
                } else {
                    (key, "OK".into(), OK)
                }
            }
            (true, _) => (
                "Raport",
                d.report_age
                    .map(|v| format!("{} temu", elapsed(v)))
                    .unwrap_or_else(|| "Brak".into()),
                if d.report_age.is_some_and(|s| s < 150) {
                    INK
                } else {
                    WARN
                },
            ),
        };
        b.text(14, y + 25, Left, 1, MUTED, key);
        b.text(
            306,
            y + 25,
            Right,
            if value.chars().count() > 16 { 0 } else { 1 },
            color,
            &value,
        );
    }
}

/// Render into a single reusable 10 KiB strip. Flush only the rows needed by
/// the panel driver. A host test can join the same strips to inspect pixels.
pub fn render<E>(
    view: View,
    s: &Snapshot,
    d: Diagnostics,
    history: &History,
    animated: [Option<i16>; 2],
    pixels: &mut [Color],
    mut flush: impl FnMut(u16, &[u16]) -> Result<(), E>,
) -> Result<(), E> {
    assert_eq!(pixels.len(), WIDTH * ROWS);
    let window = if view == View::SixHours { 21600 } else { 3600 };
    let scale = bounds(history, window);
    for top in (0..HEIGHT).step_by(ROWS) {
        pixels.fill(BG);
        let mut b = Strip {
            top: top as i32,
            pixels,
        };
        match view {
            View::Asleep => return Ok(()),
            View::Dials | View::Digits => {
                home(&mut b, s, d, view == View::Digits, history, animated)
            }
            View::Hour | View::SixHours => chart(&mut b, s, history, window, scale),
            View::Status | View::Details => diag(&mut b, s, d, view == View::Details),
        }
        flush(top as u16, pixels)?;
    }
    Ok(())
}
