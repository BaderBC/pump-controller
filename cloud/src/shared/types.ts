/** Types shared by the Worker API and the web panel. */

/**
 * Exactly what the ESP32 firmware POSTs (see `src/wifi.cpp` in this repo).
 * The device is in the field and cannot be reflashed casually, so this shape
 * is a fixed contract: extra fields are tolerated, missing ones are optional.
 */
export interface DeviceReport {
  furnaceTemperature: number;
  boilerTemperature: number;
  isPumpOn?: boolean;
  deviceVersion?: string;
  wasRestartedByWatchdog?: boolean;
  localIP?: string;
}

/** A single stored measurement. */
export interface Sample {
  /** Unix ms. */
  t: number;
  /** Furnace (piec) temperature, °C. */
  f: number;
  /** Boiler temperature, °C. */
  b: number;
  /** Pump relay state at that moment. */
  p: boolean;
}

/** A downsampled 5-minute bucket, used for ranges longer than a few hours. */
export interface Bucket {
  /** Bucket start, unix ms. */
  t: number;
  /** Average furnace / boiler temperature. */
  f: number;
  b: number;
  /** Extremes inside the bucket. */
  fMin: number;
  fMax: number;
  bMin: number;
  bMax: number;
  /** Fraction of the bucket the pump was running, 0..1. */
  p: number;
}

export type ConnectionHealth = "online" | "stale" | "offline" | "unknown";

export type PumpEventKind =
  | "pump_on"
  | "pump_off"
  | "device_online"
  | "device_offline"
  | "device_boot"
  | "watchdog_restart";

export interface PumpEvent {
  t: number;
  kind: PumpEventKind;
  detail?: string;
}

/** Live snapshot of the installation. */
export interface PumpState {
  /** Null until the device has reported at least once. */
  furnaceTemperature: number | null;
  boilerTemperature: number | null;
  isPumpOn: boolean;
  /** Furnace minus boiler — the value the firmware's hysteresis acts on. */
  delta: number | null;
  /** Unix ms of the last accepted device report. */
  lastReportAt: number | null;
  health: ConnectionHealth;
  deviceVersion: string | null;
  localIP: string | null;
  wasRestartedByWatchdog: boolean;
  /** Unix ms when the device was first seen after the most recent outage. */
  onlineSince: number | null;
  /** Unix ms of the last pump on/off transition — "running since 14:20". */
  pumpSince: number | null;
  /** Server time when this snapshot was produced, for clock-skew-free "x ago". */
  serverTime: number;
  stats: DayStats;
  diagnostics: Diagnostics;
}

/** Rolling figures for the current local day (Europe/Warsaw). */
export interface DayStats {
  /** Seconds the pump ran today. */
  pumpSecondsToday: number;
  /** Number of pump start-ups today. */
  pumpCyclesToday: number;
  furnaceMin: number | null;
  furnaceMax: number | null;
  boilerMin: number | null;
  boilerMax: number | null;
  /** Reports accepted today. */
  reportsToday: number;
}

export interface Diagnostics {
  /** Reports accepted since the Durable Object was created. */
  totalReports: number;
  /** Device reboots inferred from the firmware's watchdog flag / uptime resets. */
  watchdogRestarts: number;
  /** Rows currently held in the raw-sample table. */
  storedSamples: number;
  storedBuckets: number;
  /** Longest gap between two reports in the last 24h, seconds. */
  worstGapSeconds24h: number | null;
  /** Live websocket clients attached to the panel. */
  connectedClients: number;
}

export type HistoryRange = "1h" | "6h" | "24h" | "7d" | "30d";

export interface HistoryResponse {
  range: HistoryRange;
  /** "raw" for the short ranges, "bucket" for the long ones. */
  resolution: "raw" | "bucket";
  from: number;
  to: number;
  points: HistoryPoint[];
  /** Contiguous windows where the pump was running, for the chart's bands. */
  pumpWindows: Array<{ from: number; to: number }>;
  serverTime: number;
}

export interface HistoryPoint {
  t: number;
  f: number | null;
  b: number | null;
  /** 0..1 duty cycle for bucketed points, 0/1 for raw ones. */
  p: number;
  fMin?: number;
  fMax?: number;
  bMin?: number;
  bMax?: number;
}

/** Messages pushed over the /api/live websocket. */
export type LiveMessage =
  | { type: "state"; state: PumpState }
  | { type: "sample"; sample: Sample; state: PumpState }
  | { type: "event"; event: PumpEvent }
  | { type: "pong"; t: number };
