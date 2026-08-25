import { Hono } from "hono";
import { cors } from "hono/cors";
import type { DeviceReport, HistoryRange, Sample } from "../shared/types";
import { PumpMonitor } from "./monitor";

export { PumpMonitor };

const RANGES: HistoryRange[] = ["1h", "6h", "24h", "7d", "30d"];

/** DS18B20 range, used to reject obvious garbage. */
const TEMP_MIN = -55;
const TEMP_MAX = 125;

const app = new Hono<{ Bindings: Env }>();

app.use("/api/*", cors({ origin: "*", allowMethods: ["GET", "POST", "OPTIONS"] }));

const monitor = (env: Env) => env.PUMP_MONITOR.get(env.PUMP_MONITOR.idFromName("main"));

/** Empty in wrangler.jsonc; a deployed secret of the same name replaces it. */
const deviceToken = (env: Env): string => (env.DEVICE_TOKEN as string) ?? "";

const parseRange = (value: string | undefined): HistoryRange =>
  RANGES.includes(value as HistoryRange) ? (value as HistoryRange) : "24h";

/**
 * Device ingest.
 *
 * `POST /api` is the path the deployed firmware uses (SERVER_URL in src/wifi.hpp);
 * `/api/ingest` is the same handler under a clearer name for anything written later.
 * The reply is short plain text — the firmware only looks at the status code.
 */
async function ingest(c: import("hono").Context<{ Bindings: Env }>) {
  const expected = deviceToken(c.env);
  if (expected && c.req.header("x-device-token") !== expected) {
    return c.text("unauthorized", 401);
  }

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.text("invalid json", 400);
  }

  const report = body as Partial<DeviceReport>;
  const furnace = Number(report?.furnaceTemperature);
  const boiler = Number(report?.boilerTemperature);

  const valid = (v: number) => Number.isFinite(v) && v >= TEMP_MIN && v <= TEMP_MAX;
  if (!valid(furnace) || !valid(boiler)) {
    return c.text("invalid data", 400);
  }

  await monitor(c.env).ingest({
    furnaceTemperature: furnace,
    boilerTemperature: boiler,
    isPumpOn: report.isPumpOn === true,
    deviceVersion: typeof report.deviceVersion === "string" ? report.deviceVersion.slice(0, 32) : undefined,
    wasRestartedByWatchdog: report.wasRestartedByWatchdog === true,
    localIP: typeof report.localIP === "string" ? report.localIP.slice(0, 45) : undefined,
  });

  return c.text("ok");
}

app.post("/api", ingest);
app.post("/api/ingest", ingest);

/** Current snapshot — everything the panel shows above the chart. */
app.get("/api/state", async (c) => {
  const state = await monitor(c.env).snapshot();
  return c.json(state, 200, { "cache-control": "no-store" });
});

/** Time series for the chart. */
app.get("/api/history", async (c) => {
  const history = await monitor(c.env).history(parseRange(c.req.query("range")));
  return c.json(history, 200, { "cache-control": "no-store" });
});

/** Recent transitions: pump starts/stops, reboots, outages. */
app.get("/api/events", async (c) => {
  const limit = Number(c.req.query("limit") ?? 50);
  const events = await monitor(c.env).events(Number.isFinite(limit) ? limit : 50);
  return c.json({ events }, 200, { "cache-control": "no-store" });
});

/** Spreadsheet-friendly dump of the 5-minute buckets. */
app.get("/api/export.csv", async (c) => {
  const range = parseRange(c.req.query("range"));
  const csv = await monitor(c.env).exportCsv(range);
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="kotlownia-${range}.csv"`,
      "cache-control": "no-store",
    },
  });
});

/** Live push. Falls back to polling on the client if the upgrade fails. */
app.get("/api/live", async (c) => {
  if (c.req.header("upgrade")?.toLowerCase() !== "websocket") {
    return c.text("expected websocket", 426);
  }
  return monitor(c.env).fetch(c.req.raw);
});

app.get("/api/health", (c) => c.json({ ok: true, time: Date.now() }));

app.get("/api/config", (c) => c.json({ title: c.env.PANEL_TITLE ?? "Kotłownia" }));

/** Wipes stored history. Guarded by the same optional token as ingest. */
app.post("/api/reset", async (c) => {
  const expected = deviceToken(c.env);
  if (!expected || c.req.header("x-device-token") !== expected) {
    return c.text("unauthorized", 401);
  }
  await monitor(c.env).reset();
  return c.json({ ok: true });
});

/**
 * Local-only history backfill. ALLOW_SEED is set in `.dev.vars`, never in
 * wrangler.jsonc, so this route does not exist on the deployed Worker.
 */
app.post("/api/seed", async (c) => {
  if ((c.env as { ALLOW_SEED?: string }).ALLOW_SEED !== "1") return c.text("not found", 404);
  const body = (await c.req.json()) as { samples?: Sample[] };
  const samples = (body.samples ?? []).filter(
    (s) => Number.isFinite(s.t) && Number.isFinite(s.f) && Number.isFinite(s.b),
  );
  const written = await monitor(c.env).seed(samples);
  return c.json({ ok: true, written });
});

app.all("/api/*", (c) => c.text("not found", 404));

// Anything that is not the API is the single-page app.
app.all("*", (c) => c.env.ASSETS.fetch(c.req.raw));

export default app;
