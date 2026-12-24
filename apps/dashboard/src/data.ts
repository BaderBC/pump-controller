import { type Sample, hasGap } from "@boiler/protocol";
export type EventItem = {
  id: string;
  action: string;
  at: number;
  result: string;
};
export type Data = {
  samples: Sample[];
  last: Sample | null;
  events: EventItem[];
};
export const clock = (ts: number, seconds = false) =>
  new Date(ts).toLocaleTimeString("pl-PL", {
    hour: "2-digit",
    minute: "2-digit",
    ...(seconds ? { second: "2-digit" } : {}),
  });
export const date = (ts: number) =>
  new Date(ts).toLocaleDateString("pl-PL", { day: "numeric", month: "short" });
export function duration(seconds: number) {
  const hours = Math.floor(seconds / 3600),
    m = Math.floor((seconds % 3600) / 60);
  return hours >= 24
    ? Math.floor(hours / 24) + " d " + (hours % 24) + " h"
    : hours
      ? hours + " h " + m + " min"
      : m
        ? m + " min"
        : Math.floor(seconds) + " s";
}
export const degrees = (raw: number | null | undefined) =>
  raw == null ? "—" : (raw / 16).toFixed(1).replace(".", ",");
export const names = [
  "Przegląd",
  "Sterownik",
  "Konsola",
  "Aktualizacje",
  "Ustawienia",
];
export const ranges = ["1 godz.", "6 godz.", "24 godz.", "7 dni", "30 dni"];
export function demo(hours: number, now: number): Data {
  const samples: Sample[] = [];
  // A fixed synthetic duty cycle, relative to the end of the selected window.
  const count = Math.min(900, hours * 60);
  for (let i = 0; i <= count; i++) {
    const h = ((i - count) * hours) / count;
    const x = h + 24.76;
    const wobble =
      Math.sin(23 * x) * 0.27 +
      Math.sin(57 * x) * 0.19 +
      Math.sin(10 * x) * 0.4;
    const cycle =
      x * 2.35 + Math.sin(x * 0.74) * 0.9 + Math.cos(x * 1.25) * 0.37;
    const hot =
      52.1 +
      8.8 * Math.sin(cycle) +
      2.25 * Math.sin(5.3 * x) +
      1.2 * Math.sin(x * 8.6) +
      wobble;
    const cold =
      46.5 +
      3.8 * Math.sin(cycle - 0.99) +
      1.2 * Math.sin(5.3 * x - 1) +
      wobble * 0.46;
    const state = {
      furnace: Math.round(hot * 16),
      boiler: Math.round(cold * 16),
      pump: hot > cold + 0.6,
    };
    samples.push({
      at: now + h * 3600000,
      boot: 404,
      uptime_s: 3184870 + Math.round(h * 3600),
      errors: 0,
      version: "2.2.0",
      ip: "192.0.2.12",
      reset: 1,
      rssi: -52,
      heap: 204544,
      psram: 8388608,
      mac: "02:00:00:00:00:01",
      state,
    });
  }
  return {
    samples,
    last: samples.at(-1)!,
    events: ["display.press", "device.status", "display.menu"].map(
      (action, i) => ({
        id: "" + i,
        at: now - [65000, 1460000, 2910000][i],
        action,
        result: "ok",
      }),
    ),
  };
}
export function activity(samples: Sample[], demo = false) {
  const runs: { start: number; end: number }[] = [];
  let known = 0,
    duration = 0,
    starts = 0;
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1],
      b = samples[i],
      dt = b.at - a.at;
    if (dt <= 0 || (!demo && hasGap(a, b))) continue;
    known += dt;
    if (b.state.pump && !a.state.pump) starts++;
    if (a.state.pump) {
      const prev = runs.at(-1);
      if (prev?.end === a.at) prev.end = b.at;
      else runs.push({ start: a.at, end: b.at });
      duration += dt;
    }
  }
  return { runs, known, duration, starts };
}
