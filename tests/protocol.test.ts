import { describe, expect, it } from "vitest";
import {
  report,
  request,
  chunkSize,
  reply,
} from "../packages/protocol/src/index";
import { activity, demo, degrees } from "../apps/dashboard/src/data";

describe("device contract", () => {
  const sample = demo(1, Date.now()).last!;
  it("preserves DS18B20 counts and null readings", () => {
    const { at, ...r } = sample;
    expect(report.parse(r)).toEqual(r);
    expect(
      report.safeParse({
        ...r,
        state: { pump: false, furnace: null, boiler: -880 },
      }).success,
    ).toBe(true);
    for (const temp of [2001, -2032, 23.25, "12", undefined]) {
      expect(
        report.safeParse({
          ...r,
          state: { pump: true, furnace: temp, boiler: 520 },
        }).success,
      ).toBe(false);
    }
    expect(degrees(null)).toBe("—");
    expect(degrees(800)).toBe("50,0");
  });
  it("never exposes relay control or unbounded OTA writes", () => {
    const cmd = {
      id: crypto.randomUUID(),
      type: "command",
      name: "display.press",
    };
    expect(request.parse(cmd)).toEqual(cmd);
    expect(request.safeParse({ ...cmd, name: "relay.on" }).success).toBe(false);
    expect(
      request.safeParse({ ...cmd, name: "ota.install", size: 1740865 }).success,
    ).toBe(false);
    expect(
      reply.safeParse({ type: "ack", id: cmd.id, offset: chunkSize }).success,
    ).toBe(true);
    expect(
      reply.safeParse({ type: "ack", id: cmd.id, offset: -1 }).success,
    ).toBe(false);
  });
  it("excludes gaps from running and observed time", () => {
    const point = (at: number, pump: boolean) => ({
      ...sample,
      at,
      state: { ...sample.state, pump },
    });
    const result = activity([
      point(1, false),
      point(1001, true),
      point(3001, true),
      point(300001, false),
    ]);
    expect(result).toEqual({
      known: 3000,
      duration: 2000,
      starts: 1,
      runs: [{ start: 1001, end: 3001 }],
    });
  });
});
