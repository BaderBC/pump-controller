// The isolated Wrangler instance and browser are disposable. This never
// enrolls a passkey on the operator's database or sends commands to hardware.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { chromium } from "playwright";
import { WebSocket } from "ws";
import "./local.mjs";
const folder = mkdtempSync(join(tmpdir(), "boiler-test-"));
const origin = "http://localhost:8794";
const { SETUP_SECRET, DEVICE_TOKEN } = parseEnv(
  readFileSync(".dev.vars", "utf8"),
);
const args = ["--local", "--persist-to", folder];
const cli = "node_modules/.bin/wrangler";
execFileSync(cli, ["d1", "migrations", "apply", "boiler", ...args], {
  stdio: "ignore",
});
const proc = spawn(
  cli,
  [
    "dev",
    ...args,
    "--ip",
    "127.0.0.1",
    "--port",
    "8794",
    "--inspector-port",
    "9254",
    "--var",
    "ORIGIN:" + origin,
  ],
  { detached: true, stdio: "ignore" },
);
let b, device;
try {
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(origin + "/api/bootstrap");
      if (r.ok) break;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert.deepEqual(await (await fetch(origin + "/api/bootstrap")).json(), {
    claimed: false,
  });
  assert.equal((await fetch(origin + "/api/admin/overview")).status, 401);
  assert.equal(
    (await fetch(origin + "/api/auth/passkey/generate-register-options"))
      .status,
    403,
  );
  assert.equal(
    (
      await fetch(origin + "/api/bootstrap", {
        method: "POST",
        headers: { Origin: origin, "x-setup-code": "bad" },
      })
    ).status,
    403,
  );
  assert.equal(
    (await fetch(origin + "/api/auth/sign-up/email", { method: "POST" }))
      .status,
    404,
  );
  const url = origin + "/api/v1/telemetry";
  const headers = {
    authorization: "Bearer " + DEVICE_TOKEN,
    "content-type": "application/json",
  };
  const report = {
    boot: 1,
    uptime_s: 412,
    reset: 1,
    errors: 0,
    version: "2.1.1",
    ip: "192.0.2.1",
    rssi: -57,
    heap: 127202,
    state: { pump: false, furnace: null, boiler: null },
  };
  const post = () =>
    fetch(url, { method: "POST", headers, body: JSON.stringify(report) });
  assert.equal((await fetch(url, { method: "POST", body: "{}" })).status, 401);
  assert.equal((await post()).status, 204);
  device = new WebSocket("ws://127.0.0.1:8794/ws/device", { headers });
  const commands = [];
  device.on("message", (raw) => {
    const cmd = JSON.parse(raw.toString());
    commands.push(cmd.name);
    device.send(
      JSON.stringify({
        type: "reply",
        id: cmd.id,
        ok: true,
        message: "Test P1 OFF",
      }),
    );
  });
  b = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || "chrome",
    headless: true,
  });
  const p = await b.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  });
  p.setDefaultTimeout(7500);
  const c = await p.context().newCDPSession(p);
  await c.send("WebAuthn.enable");
  await c.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("response", (r) => {
    if (r.status() >= 500) errors.push(r.url().split("?")[0]);
  });
  const publicSnapshot = await (
    await fetch(origin + "/api/public/overview")
  ).json();
  function checkFields(sample) {
    assert.deepEqual(
      Object.keys(sample).filter(
        (k) => !["at", "state", "gap", "bucket"].includes(k),
      ),
      [],
    );
    assert.deepEqual(Object.keys(sample.state).sort(), [
      "boiler",
      "furnace",
      "pump",
    ]);
  }
  checkFields(publicSnapshot.last);
  publicSnapshot.samples.forEach(checkFields);
  assert.equal(publicSnapshot.events, undefined);
  const guest = new WebSocket("ws://127.0.0.1:8794/ws/public", { origin });
  const received = [];
  guest.on("message", (data) => received.push(JSON.parse(data.toString())));
  await once(guest, "open");
  await p.goto(origin);
  await p.locator(".reports").waitFor();
  assert.equal(await p.locator("nav").count(), 0);
  await p.getByText("Admin", { exact: true }).click();
  await p.getByLabel("Kod instalacyjny").fill(SETUP_SECRET);
  await p.getByText("Utwórz klucz dostępu", { exact: true }).click();
  await p.locator(".signal").waitFor();
  await p.getByText("Online", { exact: true }).waitFor();
  await p.screenshot({ path: "target/check-empty.png", fullPage: true });
  assert.equal(
    (
      await fetch(origin + "/api/bootstrap", {
        method: "POST",
        headers: { Origin: origin, "x-setup-code": SETUP_SECRET },
      })
    ).status,
    403,
  );
  // A REST report must reach the already open page, without refreshing it.
  const overviewRequests = [];
  p.on("request", (r) => {
    if (r.url().includes("/overview")) overviewRequests.push(r.url());
  });
  report.state = { furnace: 817, boiler: 747, pump: true };
  report.uptime_s++;
  assert.equal((await post()).status, 204);
  await p.waitForFunction(() =>
    document.querySelector(".value")?.textContent.includes("51,1"),
  );
  assert.equal(overviewRequests.length, 0);
  const push = received.find((m) => m.type === "telemetry");
  assert.ok(push);
  checkFields(push.sample);
  assert.equal(push.sample.state.furnace, 817);
  assert.equal((await post()).status, 204);
  const snapshot = await p.evaluate(
    async () => await (await fetch("/api/admin/overview")).json(),
  );
  assert.equal(snapshot.samples.length, 2);
  await p.getByTitle("Menu", { exact: true }).click();
  await p.locator("nav").getByText("Sterownik").click();
  const light = p.getByRole("button", { name: "Przycisk podświetlenia" });
  const menu = p.getByRole("button", { name: "Przycisk menu" });
  await light.waitFor();
  await p.waitForTimeout(300);
  await p.screenshot({ path: "target/keys-mobile.png" });
  await light.tap();
  await menu.tap();
  await light.click({ delay: 800 });
  const keyBox = await menu.boundingBox();
  await c.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [
      { x: keyBox.x + keyBox.width / 2, y: keyBox.y + keyBox.height / 2 },
    ],
  });
  await p.waitForTimeout(800);
  await c.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await p.waitForTimeout(250);
  assert.deepEqual(commands, [
    "display.press",
    "display.menu",
    "display.home",
    "display.detail",
  ]);

  await p.getByTitle("Menu", { exact: true }).click();
  await p.locator("nav").getByText("Konsola", { exact: true }).click();
  await p.getByText("device.status", { exact: true }).first().click();
  await p
    .locator(".terminal")
    .getByText("Test P1 OFF", { exact: false })
    .or(p.locator(".terminal").filter({ hasText: "Test P1 OFF" }))
    .first()
    .waitFor();
  assert.ok(received.every((m) => ["link", "telemetry"].includes(m.type)));
  const rejected = once(guest, "close");
  guest.send(
    JSON.stringify({
      type: "command",
      id: randomUUID(),
      name: "display.press",
    }),
  );
  assert.equal((await rejected)[0], 1008);
  await p.getByTitle("Menu", { exact: true }).click();
  await p.locator("nav").getByText("Ustawienia").click();
  await p.getByText("Wyloguj").click();
  await p.waitForURL(origin + "/", { waitUntil: "domcontentloaded" });
  await p.getByText("Admin", { exact: true }).click();
  await p.getByText("Zaloguj się kluczem").click();
  await p.locator(".metrics").waitFor();
  await p.goto(origin, { waitUntil: "networkidle" });
  await p.locator(".chart").waitFor();
  assert.ok(!(await p.locator("body").innerText()).includes("192.0.2.1"));
  for (const width of [320, 360, 375, 390, 430]) {
    await p.setViewportSize({ width, height: 844 });
    assert.equal(
      await p.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false,
    );
    assert.ok(
      await p.evaluate(
        () =>
          document.querySelector(".plot").getBoundingClientRect().bottom <= 775,
      ),
    );
  }
  await p.goto(origin + "/demo", { waitUntil: "networkidle" });
  for (const w of [320, 360, 375, 390, 430, 768, 1024, 1440]) {
    await p.setViewportSize({ width: w, height: 844 });
    await p.waitForTimeout(100);
    const result = await p.evaluate(() => ({
      overflow: document.documentElement.scrollWidth > innerWidth,
      chart: document.querySelector(".plot").getBoundingClientRect().bottom,
    }));
    assert.equal(result.overflow, false, "overflow at " + w);
    assert.ok(result.chart <= 750, "chart too low at " + w);
  }
  for (const range of ["1 godz.", "24 godz.", "7 dni", "30 dni", "6 godz."])
    await p.getByText(range, { exact: true }).click();
  await p.getByTitle("Ciemny motyw").click();
  await p.getByTitle("Powiększ").click();
  await p.keyboard.press("Escape");
  assert.equal(await p.locator(".zoom").count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    "Public REST and WS allowlist, read-only socket, passkey enrollment, second login, session protection, HTTP → WSS, deduplication, commands, responsive layouts and chart controls OK",
  );
} finally {
  device?.terminate();
  await b?.close();
  try {
    process.kill(-proc.pid, "SIGTERM");
  } catch {}
  rmSync(folder, { recursive: true, force: true });
}
