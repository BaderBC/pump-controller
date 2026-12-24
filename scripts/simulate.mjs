// Use only with a separate local test Worker. Never replace a live controller.
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { WebSocket } from "ws";
import { randomInt } from "node:crypto";
const { DEVICE_TOKEN } = parseEnv(readFileSync(".dev.vars", "utf8"));
const base = "http://127.0.0.1:8793";
const headers = { Authorization: "Bearer " + DEVICE_TOKEN };
const ws = new WebSocket("ws://127.0.0.1:8793/ws/device", { headers });
const boot = randomInt(1, 2147483647),
  start = Date.now();
ws.on("message", (buf, binary) => {
  if (binary) return;
  const { id, name } = JSON.parse(buf.toString());
  const ok = !name.startsWith("ota.") && name !== "device.restart";
  ws.send(
    JSON.stringify({ type: "reply", id, ok, message: "Symulator · " + name }),
  );
});
ws.on("close", () => process.exit(0));
ws.on("error", () => {
  console.error("Start the isolated Worker on port 8793");
  process.exit(1);
});
async function send() {
  const t = Math.floor((Date.now() - start) / 1000) + 1;
  const furnace = Math.round(800 + 130 * Math.sin(t / 56)),
    boiler = Math.round(700 + 70 * Math.sin(t / 56 - 0.9));
  const res = await fetch(base + "/api/v1/telemetry", {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({
      boot,
      uptime_s: t,
      state: { furnace, boiler, pump: furnace > boiler },
      reset: 1,
      version: "sim",
      ip: "192.0.2.1",
      rssi: -61,
      errors: 0,
      heap: 127001,
    }),
  });
  console.log("telemetry", res.status);
}
ws.on("open", () => {
  send();
  setInterval(send, 5000);
});
