import { DurableObject } from "cloudflare:workers";
import type {
  ConnectionHealth,
  DayStats,
  DeviceReport,
  Diagnostics,
  HistoryPoint,
  HistoryRange,
  HistoryResponse,
  LiveMessage,
  PumpEvent,
  PumpEventKind,
  PumpState,
  Sample,
} from "../shared/types";

/** Timezone the boiler room lives in — day boundaries and stats follow it. */
const TZ = "Europe/Warsaw";

/**
 * The firmware only POSTs when a temperature actually changed, so a quiet
 * device is normal for a while. These thresholds are deliberately forgiving.
 */
const STALE_AFTER_MS = 3 * 60_000;
const OFFLINE_AFTER_MS = 15 * 60_000;

/** Raw samples are kept for three days; 5-minute buckets for a year. */
const RAW_RETENTION_MS = 72 * 60 * 60_000;
const BUCKET_MS = 5 * 60_000;
const BUCKET_RETENTION_MS = 400 * 24 * 60 * 60_000;
const MAX_EVENTS = 4000;

/** Minimum spacing between two stored rows — protects the table from a chatty client. */
const MIN_SAMPLE_SPACING_MS = 2_000;
/** A gap longer than this is treated as downtime, not as pump runtime. */
const MAX_RUNTIME_ATTRIBUTION_MS = 10 * 60_000;

/** Target number of points returned for any chart range. */
const CHART_POINTS = 720;

const RANGE_MS: Record<HistoryRange, number> = {
  "1h": 60 * 60_000,
  "6h": 6 * 60 * 60_000,
  "24h": 24 * 60 * 60_000,
  "7d": 7 * 24 * 60 * 60_000,
  "30d": 30 * 24 * 60 * 60_000,
};

interface PersistedState {
  lastReportAt: number | null;
  furnace: number | null;
  boiler: number | null;
  pump: boolean;
  deviceVersion: string | null;
  localIP: string | null;
  watchdogFlag: boolean;
  onlineSince: number | null;
  pumpSince: number | null;
  totalReports: number;
  watchdogRestarts: number;
  /** Timestamp of the newest row actually written to `samples`. */
  lastStoredAt: number | null;
  /** Whether the device was considered reachable at the last evaluation. */
  wasOnline: boolean;
}

const EMPTY_STATE: PersistedState = {
  lastReportAt: null,
  furnace: null,
  boiler: null,
  pump: false,
  deviceVersion: null,
  localIP: null,
  watchdogFlag: false,
  onlineSince: null,
  pumpSince: null,
  totalReports: 0,
  watchdogRestarts: 0,
  lastStoredAt: null,
  wasOnline: false,
};

export class PumpMonitor extends DurableObject<Env> {
  private sql: SqlStorage;
  private state: PersistedState = EMPTY_STATE;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;

    ctx.blockConcurrencyWhile(async () => {
      this.migrate();
      const stored = await ctx.storage.get<PersistedState>("state");
      if (stored) this.state = { ...EMPTY_STATE, ...stored };
      // Keep the housekeeping alarm alive across restarts.
      if ((await ctx.storage.getAlarm()) === null) {
        await ctx.storage.setAlarm(Date.now() + 60_000);
      }
    });
  }

  private migrate() {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS samples (
        t INTEGER PRIMARY KEY,
        f REAL NOT NULL,
        b REAL NOT NULL,
        p INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS buckets (
        t INTEGER PRIMARY KEY,
        n INTEGER NOT NULL,
        f_sum REAL NOT NULL,
        b_sum REAL NOT NULL,
        f_min REAL NOT NULL,
        f_max REAL NOT NULL,
        b_min REAL NOT NULL,
        b_max REAL NOT NULL,
        pump_ms INTEGER NOT NULL,
        span_ms INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        t INTEGER NOT NULL,
        kind TEXT NOT NULL,
        detail TEXT
      );
      CREATE INDEX IF NOT EXISTS events_t ON events (t);
    `);
  }

  private async persist() {
    await this.ctx.storage.put("state", this.state);
  }

  // ---------------------------------------------------------------- ingest

  /**
   * Accepts one device report. Returns the resulting snapshot so the caller can
   * answer the device (and so tests can assert on it).
   */
  async ingest(report: DeviceReport): Promise<PumpState> {
    const now = Date.now();
    const f = round1(report.furnaceTemperature);
    const b = round1(report.boilerTemperature);
    const pump = report.isPumpOn === true;
    const prev = this.state;

    // A report after a long silence means the device came back.
    if (prev.lastReportAt === null || now - prev.lastReportAt > OFFLINE_AFTER_MS) {
      this.addEvent(now, "device_online");
      this.state.onlineSince = now;
    }

    // The watchdog flag stays true for a whole boot session; count the edge.
    const watchdogFlag = report.wasRestartedByWatchdog === true;
    if (watchdogFlag && !prev.watchdogFlag) {
      this.state.watchdogRestarts = prev.watchdogRestarts + 1;
      this.addEvent(now, "watchdog_restart");
    }
    if (report.deviceVersion && prev.deviceVersion && report.deviceVersion !== prev.deviceVersion) {
      this.addEvent(now, "device_boot", `v${prev.deviceVersion} → v${report.deviceVersion}`);
    }
    if (prev.lastReportAt === null || pump !== prev.pump) {
      if (prev.lastReportAt !== null) this.addEvent(now, pump ? "pump_on" : "pump_off");
      this.state.pumpSince = now;
    }

    // Pump runtime is accumulated from the interval that just ended, so it stays
    // correct even though the firmware reports irregularly.
    if (prev.lastReportAt !== null && prev.pump) {
      const elapsed = Math.min(now - prev.lastReportAt, MAX_RUNTIME_ATTRIBUTION_MS);
      if (elapsed > 0) this.addRuntime(now, elapsed);
    }

    const spacedEnough =
      prev.lastStoredAt === null || now - prev.lastStoredAt >= MIN_SAMPLE_SPACING_MS;
    if (spacedEnough) {
      this.sql.exec(
        "INSERT OR REPLACE INTO samples (t, f, b, p) VALUES (?, ?, ?, ?)",
        now,
        f,
        b,
        pump ? 1 : 0,
      );
      this.addToBucket(now, f, b);
      this.state.lastStoredAt = now;
    }

    this.state = {
      ...this.state,
      lastReportAt: now,
      furnace: f,
      boiler: b,
      pump,
      deviceVersion: report.deviceVersion ?? prev.deviceVersion,
      localIP: report.localIP ?? prev.localIP,
      watchdogFlag,
      totalReports: prev.totalReports + 1,
      wasOnline: true,
    };
    await this.persist();

    const snapshot = this.snapshot(now);
    const sample: Sample = { t: now, f, b, p: pump };
    this.broadcast({ type: "sample", sample, state: snapshot });
    return snapshot;
  }

  private addToBucket(t: number, f: number, b: number) {
    const bt = Math.floor(t / BUCKET_MS) * BUCKET_MS;
    this.sql.exec(
      `INSERT INTO buckets (t, n, f_sum, b_sum, f_min, f_max, b_min, b_max, pump_ms, span_ms)
       VALUES (?, 1, ?, ?, ?, ?, ?, ?, 0, 0)
       ON CONFLICT(t) DO UPDATE SET
         n = n + 1,
         f_sum = f_sum + excluded.f_sum,
         b_sum = b_sum + excluded.b_sum,
         f_min = MIN(f_min, excluded.f_min),
         f_max = MAX(f_max, excluded.f_max),
         b_min = MIN(b_min, excluded.b_min),
         b_max = MAX(b_max, excluded.b_max)`,
      bt,
      f,
      b,
      f,
      f,
      b,
      b,
    );
  }

  /** Credits `ms` of pump runtime (and elapsed time) to the bucket holding `t`. */
  private addRuntime(t: number, ms: number) {
    const bt = Math.floor(t / BUCKET_MS) * BUCKET_MS;
    const updated = this.sql.exec(
      "UPDATE buckets SET pump_ms = pump_ms + ?, span_ms = span_ms + ? WHERE t = ?",
      Math.round(ms),
      Math.round(ms),
      bt,
    ).rowsWritten;
    if (updated === 0) {
      this.sql.exec(
        `INSERT INTO buckets (t, n, f_sum, b_sum, f_min, f_max, b_min, b_max, pump_ms, span_ms)
         VALUES (?, 0, 0, 0, 0, 0, 0, 0, ?, ?)
         ON CONFLICT(t) DO UPDATE SET pump_ms = pump_ms + excluded.pump_ms,
                                      span_ms = span_ms + excluded.span_ms`,
        bt,
        Math.round(ms),
        Math.round(ms),
      );
    }
  }

  private addEvent(t: number, kind: PumpEventKind, detail?: string) {
    this.sql.exec("INSERT INTO events (t, kind, detail) VALUES (?, ?, ?)", t, kind, detail ?? null);
    this.broadcast({ type: "event", event: { t, kind, detail } });
  }

  // ------------------------------------------------------------- snapshots

  private health(now: number): ConnectionHealth {
    if (this.state.lastReportAt === null) return "unknown";
    const age = now - this.state.lastReportAt;
    if (age <= STALE_AFTER_MS) return "online";
    if (age <= OFFLINE_AFTER_MS) return "stale";
    return "offline";
  }

  snapshot(now = Date.now()): PumpState {
    const s = this.state;
    const delta = s.furnace !== null && s.boiler !== null ? round1(s.furnace - s.boiler) : null;
    return {
      furnaceTemperature: s.furnace,
      boilerTemperature: s.boiler,
      isPumpOn: s.pump,
      delta,
      lastReportAt: s.lastReportAt,
      health: this.health(now),
      deviceVersion: s.deviceVersion,
      localIP: s.localIP,
      wasRestartedByWatchdog: s.watchdogFlag,
      onlineSince: s.onlineSince,
      pumpSince: s.pumpSince,
      serverTime: now,
      stats: this.dayStats(now),
      diagnostics: this.diagnostics(now),
    };
  }

  private dayStats(now: number): DayStats {
    const dayStart = startOfLocalDay(now, TZ);

    const agg = this.sql
      .exec<{
        n: number;
        f_min: number | null;
        f_max: number | null;
        b_min: number | null;
        b_max: number | null;
      }>(
        "SELECT COUNT(*) AS n, MIN(f) AS f_min, MAX(f) AS f_max, MIN(b) AS b_min, MAX(b) AS b_max FROM samples WHERE t >= ?",
        dayStart,
      )
      .one();

    const runtime = this.sql
      .exec<{ ms: number | null }>(
        "SELECT SUM(pump_ms) AS ms FROM buckets WHERE t >= ?",
        dayStart,
      )
      .one();

    const cycles = this.sql
      .exec<{ n: number }>(
        "SELECT COUNT(*) AS n FROM events WHERE t >= ? AND kind = 'pump_on'",
        dayStart,
      )
      .one();

    // Runtime that has not been credited to a bucket yet (the pump is running now).
    let liveMs = 0;
    if (this.state.pump && this.state.lastReportAt !== null) {
      liveMs = Math.min(now - this.state.lastReportAt, MAX_RUNTIME_ATTRIBUTION_MS);
    }

    return {
      pumpSecondsToday: Math.round(((runtime.ms ?? 0) + liveMs) / 1000),
      pumpCyclesToday: cycles.n,
      furnaceMin: agg.f_min,
      furnaceMax: agg.f_max,
      boilerMin: agg.b_min,
      boilerMax: agg.b_max,
      reportsToday: agg.n,
    };
  }

  private diagnostics(now: number): Diagnostics {
    const counts = this.sql
      .exec<{ samples: number; buckets: number }>(
        "SELECT (SELECT COUNT(*) FROM samples) AS samples, (SELECT COUNT(*) FROM buckets) AS buckets",
      )
      .one();

    // Widest silence in the last 24h, straight from consecutive sample times.
    const gap = this.sql
      .exec<{ gap: number | null }>(
        `SELECT MAX(d) AS gap FROM (
           SELECT t - LAG(t) OVER (ORDER BY t) AS d FROM samples WHERE t >= ?
         )`,
        now - RANGE_MS["24h"],
      )
      .one();

    return {
      totalReports: this.state.totalReports,
      watchdogRestarts: this.state.watchdogRestarts,
      storedSamples: counts.samples,
      storedBuckets: counts.buckets,
      worstGapSeconds24h: gap.gap === null ? null : Math.round(gap.gap / 1000),
      connectedClients: this.ctx.getWebSockets().length,
    };
  }

  // --------------------------------------------------------------- history

  history(range: HistoryRange): HistoryResponse {
    const now = Date.now();
    const span = RANGE_MS[range];
    const from = now - span;
    const useRaw = from >= now - RAW_RETENTION_MS && span <= RANGE_MS["24h"];
    const step = useRaw
      ? Math.max(5_000, Math.ceil(span / CHART_POINTS / 1000) * 1000)
      : Math.max(BUCKET_MS, Math.ceil(span / CHART_POINTS / BUCKET_MS) * BUCKET_MS);

    const points: HistoryPoint[] = useRaw
      ? this.sql
          .exec<{
            bt: number;
            f: number;
            b: number;
            f_min: number;
            f_max: number;
            b_min: number;
            b_max: number;
            p: number;
          }>(
            `SELECT CAST(t / ?1 AS INTEGER) * ?1 AS bt, AVG(f) AS f, AVG(b) AS b,
                    MIN(f) AS f_min, MAX(f) AS f_max, MIN(b) AS b_min, MAX(b) AS b_max,
                    AVG(p) AS p
             FROM samples WHERE t >= ?2 GROUP BY bt ORDER BY bt`,
            step,
            from,
          )
          .toArray()
          .map((r) => ({
            t: r.bt,
            f: round1(r.f),
            b: round1(r.b),
            p: r.p,
            fMin: round1(r.f_min),
            fMax: round1(r.f_max),
            bMin: round1(r.b_min),
            bMax: round1(r.b_max),
          }))
      : this.sql
          .exec<{
            bt: number;
            n: number;
            f_sum: number;
            b_sum: number;
            f_min: number;
            f_max: number;
            b_min: number;
            b_max: number;
            pump_ms: number;
          }>(
            `SELECT CAST(t / ?1 AS INTEGER) * ?1 AS bt, SUM(n) AS n, SUM(f_sum) AS f_sum, SUM(b_sum) AS b_sum,
                    MIN(f_min) AS f_min, MAX(f_max) AS f_max, MIN(b_min) AS b_min, MAX(b_max) AS b_max,
                    SUM(pump_ms) AS pump_ms
             FROM buckets WHERE t >= ?2 AND n > 0 GROUP BY bt ORDER BY bt`,
            step,
            from,
          )
          .toArray()
          .map((r) => ({
            t: r.bt,
            f: r.n > 0 ? round1(r.f_sum / r.n) : null,
            b: r.n > 0 ? round1(r.b_sum / r.n) : null,
            p: clamp01(r.pump_ms / step),
            fMin: round1(r.f_min),
            fMax: round1(r.f_max),
            bMin: round1(r.b_min),
            bMax: round1(r.b_max),
          }));

    return {
      range,
      resolution: useRaw ? "raw" : "bucket",
      from,
      to: now,
      points,
      pumpWindows: this.pumpWindows(from, now),
      serverTime: now,
    };
  }

  /**
   * Contiguous pump-on windows, reconstructed from the transition log. Returns
   * an empty list when there are so many windows that bands would be noise.
   */
  private pumpWindows(from: number, to: number): Array<{ from: number; to: number }> {
    const rows = this.sql
      .exec<{ t: number; kind: string }>(
        "SELECT t, kind FROM events WHERE t >= ? AND t <= ? AND kind IN ('pump_on','pump_off') ORDER BY t",
        from,
        to,
      )
      .toArray();

    // What was the pump doing when the window opened?
    const before = this.sql
      .exec<{ kind: string }>(
        "SELECT kind FROM events WHERE t < ? AND kind IN ('pump_on','pump_off') ORDER BY t DESC LIMIT 1",
        from,
      )
      .toArray();

    const windows: Array<{ from: number; to: number }> = [];
    let openedAt: number | null = before[0]?.kind === "pump_on" ? from : null;

    for (const row of rows) {
      if (row.kind === "pump_on" && openedAt === null) {
        openedAt = row.t;
      } else if (row.kind === "pump_off" && openedAt !== null) {
        if (row.t > openedAt) windows.push({ from: openedAt, to: row.t });
        openedAt = null;
      }
    }
    if (openedAt !== null && this.state.pump) windows.push({ from: openedAt, to });

    return windows.length > 300 ? [] : windows;
  }

  events(limit: number): PumpEvent[] {
    return this.sql
      .exec<{ t: number; kind: string; detail: string | null }>(
        "SELECT t, kind, detail FROM events ORDER BY t DESC LIMIT ?",
        Math.min(Math.max(limit, 1), 200),
      )
      .toArray()
      .map((r) => ({ t: r.t, kind: r.kind as PumpEventKind, detail: r.detail ?? undefined }));
  }

  /** 5-minute rows for the CSV export, oldest first. */
  exportCsv(range: HistoryRange): string {
    const from = Date.now() - RANGE_MS[range];
    const rows = this.sql
      .exec<{
        t: number;
        n: number;
        f_sum: number;
        b_sum: number;
        f_min: number;
        f_max: number;
        b_min: number;
        b_max: number;
        pump_ms: number;
      }>(
        `SELECT t, n, f_sum, b_sum, f_min, f_max, b_min, b_max, pump_ms
         FROM buckets WHERE t >= ? AND n > 0 ORDER BY t`,
        from,
      )
      .toArray();

    const lines = [
      "time,furnace_avg,boiler_avg,furnace_min,furnace_max,boiler_min,boiler_max,pump_seconds",
    ];
    for (const r of rows) {
      lines.push(
        [
          new Date(r.t).toISOString(),
          round1(r.f_sum / r.n),
          round1(r.b_sum / r.n),
          r.f_min,
          r.f_max,
          r.b_min,
          r.b_max,
          Math.round(r.pump_ms / 1000),
        ].join(","),
      );
    }
    return lines.join("\n");
  }

  // ------------------------------------------------------------- websocket

  /**
   * WebSocket upgrades have to go through `fetch()` — RPC cannot carry a socket.
   * Hibernation is used so idle panels cost nothing while the boiler is quiet.
   */
  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
      return new Response("expected websocket", { status: 426 });
    }
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    server.send(JSON.stringify({ type: "state", state: this.snapshot() } satisfies LiveMessage));
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    if (typeof message !== "string") return;
    if (message === "ping") {
      ws.send(JSON.stringify({ type: "pong", t: Date.now() } satisfies LiveMessage));
      return;
    }
    if (message === "state") {
      ws.send(JSON.stringify({ type: "state", state: this.snapshot() } satisfies LiveMessage));
    }
  }

  override async webSocketClose(ws: WebSocket, code: number, reason: string) {
    // 1005 = no status; passing it back through close() is a protocol error.
    ws.close(code === 1005 ? 1000 : code, reason);
  }

  private broadcast(message: LiveMessage) {
    const payload = JSON.stringify(message);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(payload);
      } catch {
        // The socket is gone; the close handler will clean it up.
      }
    }
  }

  // --------------------------------------------------------------- upkeep

  override async alarm() {
    const now = Date.now();

    // Notice the device dropping off, once per outage.
    if (this.state.wasOnline && this.state.lastReportAt !== null) {
      if (now - this.state.lastReportAt > OFFLINE_AFTER_MS) {
        this.state.wasOnline = false;
        // Credit the runtime up to the moment we lost contact.
        if (this.state.pump) {
          this.addRuntime(this.state.lastReportAt, MAX_RUNTIME_ATTRIBUTION_MS);
          this.state.pump = false;
          this.state.pumpSince = this.state.lastReportAt;
          this.addEvent(this.state.lastReportAt, "pump_off", "brak kontaktu");
        }
        this.addEvent(now, "device_offline");
        await this.persist();
      }
    }

    this.prune(now);
    this.broadcast({ type: "state", state: this.snapshot(now) });
    await this.ctx.storage.setAlarm(now + 60_000);
  }

  private prune(now: number) {
    this.sql.exec("DELETE FROM samples WHERE t < ?", now - RAW_RETENTION_MS);
    this.sql.exec("DELETE FROM buckets WHERE t < ?", now - BUCKET_RETENTION_MS);
    this.sql.exec(
      "DELETE FROM events WHERE id NOT IN (SELECT id FROM events ORDER BY t DESC LIMIT ?)",
      MAX_EVENTS,
    );
  }

  /**
   * Backfills history from a pre-built series, oldest first. Only reachable when
   * ALLOW_SEED is set locally — it exists so the panel can be demoed and
   * eyeballed against realistic data without waiting a month for it.
   */
  async seed(samples: Sample[]): Promise<number> {
    let previous: Sample | null = null;
    let lastTransition: number | null = null;

    for (const sample of samples) {
      const f = round1(sample.f);
      const b = round1(sample.b);
      this.sql.exec(
        "INSERT OR REPLACE INTO samples (t, f, b, p) VALUES (?, ?, ?, ?)",
        sample.t,
        f,
        b,
        sample.p ? 1 : 0,
      );
      this.addToBucket(sample.t, f, b);
      if (previous) {
        if (previous.p) {
          this.addRuntime(sample.t, Math.min(sample.t - previous.t, MAX_RUNTIME_ATTRIBUTION_MS));
        }
        if (previous.p !== sample.p) {
          this.sql.exec(
            "INSERT INTO events (t, kind, detail) VALUES (?, ?, NULL)",
            sample.t,
            sample.p ? "pump_on" : "pump_off",
          );
          lastTransition = sample.t;
        }
      }
      previous = sample;
    }

    if (previous) {
      this.state = {
        ...this.state,
        lastReportAt: previous.t,
        lastStoredAt: previous.t,
        furnace: previous.f,
        boiler: previous.b,
        pump: previous.p,
        pumpSince: lastTransition ?? this.state.pumpSince ?? previous.t,
        onlineSince: this.state.onlineSince ?? samples[0]?.t ?? previous.t,
        totalReports: this.state.totalReports + samples.length,
        wasOnline: true,
      };
      await this.persist();
    }

    this.prune(Date.now());
    this.broadcast({ type: "state", state: this.snapshot() });
    return samples.length;
  }

  /** Wipes stored history. Used by the maintenance endpoint. */
  async reset(): Promise<void> {
    this.sql.exec("DELETE FROM samples");
    this.sql.exec("DELETE FROM buckets");
    this.sql.exec("DELETE FROM events");
    this.state = { ...EMPTY_STATE };
    await this.persist();
    this.broadcast({ type: "state", state: this.snapshot() });
  }
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Midnight in `tz`, expressed as a unix timestamp — DST-safe. */
export function startOfLocalDay(ts: number, tz: string): number {
  const offset = tzOffsetMs(ts, tz);
  const localMidnight = Math.floor((ts + offset) / 86_400_000) * 86_400_000;
  // Re-measure the offset at the candidate instant so DST switches land right.
  return localMidnight - tzOffsetMs(localMidnight - offset, tz);
}

function tzOffsetMs(ts: number, tz: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(ts));

  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? "0");
  const asUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
    get("second"),
  );
  return asUtc - Math.floor(ts / 1000) * 1000;
}
