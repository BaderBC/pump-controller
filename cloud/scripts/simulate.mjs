#!/usr/bin/env node
/**
 * Fills a locally running Worker with a plausible boiler-room history so the
 * panel can be developed and reviewed against real-looking data.
 *
 *   node scripts/simulate.mjs [--hours 720] [--url http://127.0.0.1:8787]
 *
 * It reproduces the firmware's own logic: DS18B20 noise, the ±1 °C / -0.5 °C
 * hysteresis on furnace-minus-boiler, the 25/90 °C cut-outs, reports only when a
 * temperature actually changed, plus a couple of outages.
 */

const args = new Map();
for (let i = 2; i < process.argv.length; i += 2) {
  args.set(process.argv[i].replace(/^--/, ""), process.argv[i + 1]);
}

const HOURS = Number(args.get("hours") ?? 720);
const URL_BASE = args.get("url") ?? "http://127.0.0.1:8787";
const STEP_MS = 30_000;

const MIN_TEMPERATURE = 25;
const MAX_TEMPERATURE = 90;
const HYSTERESIS_ON = 1;
const HYSTERESIS_OFF = -0.5;

const end = Date.now() - 60_000;
const start = end - HOURS * 3600_000;

let furnace = 42;
let boiler = 38;
let pump = false;
const samples = [];

/** Two stoking sessions a day, morning and evening, like a hand-fed furnace. */
function firing(ts) {
  const hour = new Date(ts).getHours() + new Date(ts).getMinutes() / 60;
  const morning = Math.exp(-((hour - 7.5) ** 2) / 4);
  const evening = Math.exp(-((hour - 18.5) ** 2) / 6);
  return Math.min(1, morning + evening);
}

for (let t = start; t <= end; t += STEP_MS) {
  // Two multi-hour outages, so offline handling has something to show.
  const intoRun = t - start;
  const outage =
    (intoRun > 0.32 * (end - start) && intoRun < 0.33 * (end - start)) ||
    (intoRun > 0.71 * (end - start) && intoRun < 0.715 * (end - start));

  const target = 34 + firing(t) * 44 + Math.sin(intoRun / 5_400_000) * 3;
  furnace += (target - furnace) * 0.05 + (Math.random() - 0.5) * 0.35;

  // The boiler follows the furnace only while the pump moves water.
  if (pump) boiler += (furnace - boiler) * 0.045 + (Math.random() - 0.5) * 0.2;
  else boiler -= 0.05 + Math.random() * 0.05;
  boiler = Math.max(18, boiler);

  const delta = furnace - boiler;
  if (furnace <= MIN_TEMPERATURE || furnace >= MAX_TEMPERATURE) pump = false;
  else if (delta >= HYSTERESIS_ON) pump = true;
  else if (delta <= HYSTERESIS_OFF) pump = false;

  if (outage) continue;

  const f = Math.round(furnace * 10) / 10;
  const b = Math.round(boiler * 10) / 10;
  const previous = samples[samples.length - 1];
  // The firmware skips a report when neither reading moved.
  if (previous && previous.f === f && previous.b === b && previous.p === pump) continue;

  samples.push({ t, f, b, p: pump });
}

console.log(`generated ${samples.length} samples over ${HOURS}h`);

const CHUNK = 5000;
let written = 0;
for (let i = 0; i < samples.length; i += CHUNK) {
  const res = await fetch(`${URL_BASE}/api/seed`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ samples: samples.slice(i, i + CHUNK) }),
  });
  if (!res.ok) {
    console.error(`seed failed: ${res.status} ${await res.text()}`);
    process.exit(1);
  }
  written += (await res.json()).written;
  process.stdout.write(`\rseeded ${written}/${samples.length}`);
}
console.log("\ndone");
