import { z } from "zod";
const temp = z.int().min(-880).max(2000).nullable();
const counter = z.uint32();
export const report = z
  .object({
    state: z.object({ furnace: temp, boiler: temp, pump: z.boolean() }),
    boot: counter,
    uptime_s: counter,
    errors: counter,
    reset: counter,
    version: z.string().regex(/^[\w.+-]{1,48}$/),
    ip: z.ipv4(),
    rssi: z.int().min(-127).max(0).optional(),
    heap: counter.optional(),
    psram: counter.optional(),
    mac: z.string().max(20).optional(),
    tft: z.boolean().optional(),
  })
  .strict();
export type Report = z.infer<typeof report>;
export type Sample = Report & {
  at: number;
  publicIp?: string;
  gap?: boolean;
  bucket?: number;
};
export const commands = [
  "device.status",
  "device.diagnostics",
  "display.menu",
  "display.detail",
  "display.home",
  "display.press",
  "wifi.scan",
  "logs.subscribe",
  "logs.unsubscribe",
  "device.restart",
  "ota.install",
  "ota.cancel",
] as const;
export type Command = (typeof commands)[number];
export const request = z
  .object({
    type: z.literal("command"),
    id: z.uuid(),
    name: z.enum(commands),
    size: z.int().min(65).max(1740864).optional(),
  })
  .strict();
export const reply = z
  .object({
    type: z.enum(["reply", "log", "ack"]),
    id: z.uuid().optional(),
    ok: z.boolean().optional(),
    message: z.string().max(4096).optional(),
    offset: z.uint32().optional(),
  })
  .strict();
export const intervals = [1, 6, 24, 168, 720];
export const chunkSize = 2048;
export const staleMs = 150000;
export function hasGap(previous: Sample, next: Sample) {
  const dt = next.at - previous.at;
  return (
    next.gap === true ||
    previous.boot !== next.boot ||
    dt < 0 ||
    dt > staleMs + (next.bucket ?? 0)
  );
}

// Both public transports use this allowlist. Newly added device fields stay private.
export function publicSample(s: Sample) {
  const { furnace, boiler, pump } = s.state;
  return {
    at: s.at,
    state: { furnace, boiler, pump },
    gap: s.gap,
    bucket: s.bucket,
  };
}
