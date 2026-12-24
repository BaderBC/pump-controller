import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { getSignedCookie, setSignedCookie } from "hono/cookie";
import { timingSafeEqual } from "node:crypto";
import { auth, claimed, type Env } from "./auth";
import { report, intervals, publicSample, type Sample } from "@boiler/protocol";
export { DeviceHub } from "./hub";

const app = new Hono<{ Bindings: Env }>();
app.use("*", async (c, next) => {
  const { ORIGIN, API_LIMIT, AUTH_LIMIT } = c.env;
  const url = new URL(c.req.url);
  if (ORIGIN.startsWith("https://")) {
    if (url.protocol === "http:")
      return c.redirect(ORIGIN + url.pathname + url.search, 308);
    if (url.origin !== ORIGIN) return c.body(null, 403);
    c.header("Strict-Transport-Security", "max-age=31536000");
  }
  const sensitive =
    url.pathname.startsWith("/api/auth/") || url.pathname === "/api/bootstrap";
  const limit = sensitive ? AUTH_LIMIT : API_LIMIT;
  if (limit) {
    const key = c.req.header("cf-connecting-ip") || "unknown";
    if (!(await limit.limit({ key })).success) {
      c.header("Retry-After", "60");
      return c.body(null, 429);
    }
  }
  await next();
});
function matches(a: string | undefined, b: string) {
  const x = Buffer.from(a || ""),
    y = Buffer.from(b);
  return y.length >= 32 && x.length === y.length && timingSafeEqual(x, y);
}
const hub = (e: Env) => e.HUB.get(e.HUB.idFromName("boiler-01"));
const device = (r: Request, e: Env) =>
  !!e.DEVICE_TOKEN &&
  matches(r.headers.get("authorization") ?? "", "Bearer " + e.DEVICE_TOKEN);
const owner = (r: Request, e: Env) =>
  auth(e).api.getSession({ headers: r.headers });
const lease = (e: Env) =>
  e.DB.prepare("INSERT OR REPLACE INTO live(id,until) VALUES(1,?)")
    .bind(Date.now() + 45000)
    .run();
app.use("/api/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});
app.use("/api/*", bodyLimit({ maxSize: 16384 }));
app.get("/api/bootstrap", async (c) =>
  c.json({ claimed: await claimed(c.env) }),
);
app.post("/api/bootstrap", async (c) => {
  if (
    c.req.header("origin") !== c.env.ORIGIN ||
    (await claimed(c.env)) ||
    !matches(c.req.header("x-setup-code"), c.env.SETUP_SECRET)
  )
    return c.body(null, 403);
  await setSignedCookie(
    c,
    "enroll",
    String(Date.now() + 180000),
    c.env.BETTER_AUTH_SECRET,
    {
      httpOnly: true,
      maxAge: 180,
      sameSite: "Strict",
      secure: c.env.ORIGIN.startsWith("https:"),
      path: "/api/auth",
    },
  );
  return c.body(null, 204);
});
app.on(["GET", "POST"], "/api/auth/*", async (c) => {
  const route = c.req.path.slice(9);
  if (
    !/^\/(get-session|sign-out|passkey\/(generate-register-options|generate-authenticate-options|verify-registration|verify-authentication|list-user-passkeys|delete-passkey|update-passkey))$/.test(
      route,
    )
  )
    return c.notFound();
  if (c.req.method === "POST" && c.req.header("origin") !== c.env.ORIGIN)
    return c.body(null, 403);
  const first =
    (route === "/passkey/generate-register-options" ||
      route === "/passkey/verify-registration") &&
    !(await claimed(c.env));
  if (
    first &&
    !(
      Number(await getSignedCookie(c, c.env.BETTER_AUTH_SECRET, "enroll")) >
      Date.now()
    )
  )
    return c.body(null, 403);
  const signout = route === "/sign-out" ? await owner(c.req.raw, c.env) : null;
  const result = await auth(c.env, first).handler(c.req.raw);
  if (signout && result.ok)
    await hub(c.env).fetch("https://internal/logout", {
      method: "POST",
      body: signout.session.id,
    });
  return result;
});
app.post("/api/v1/telemetry", async (c) => {
  if (!device(c.req.raw, c.env)) return c.body(null, 401);
  const data = report.safeParse(await c.req.json().catch(() => null));
  if (!data.success) return c.body(null, 422);
  const r = data.data;
  const item: Sample = {
    ...r,
    at: Date.now(),
    publicIp: c.env.ORIGIN.startsWith("http://localhost")
      ? undefined
      : c.req.header("cf-connecting-ip"),
  };
  const [write, presence] = await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO samples(at,boot,uptime,body)
    SELECT ?1,?2,?3,?4 WHERE NOT EXISTS(SELECT 1 FROM samples WHERE boot=?2 AND uptime>=?3)
    AND (?2=(SELECT boot FROM samples ORDER BY id DESC LIMIT 1) OR NOT EXISTS(SELECT 1 FROM samples WHERE boot=?2))`,
    ).bind(item.at, r.boot, r.uptime_s, JSON.stringify(item)),
    c.env.DB.prepare("SELECT 1 FROM live WHERE id=1 AND until>?").bind(item.at),
  ]);
  if (write.meta.changes && presence.results.length) {
    c.executionCtx.waitUntil(
      hub(c.env)
        .fetch("https://internal/sample", {
          method: "POST",
          body: JSON.stringify(item),
        })
        .then((r) => r.body?.cancel()),
    );
  }
  return c.body(null, 204);
});
app.use("/api/admin/*", async (c, next) => {
  if (c.req.method !== "GET" && c.req.header("origin") !== c.env.ORIGIN)
    return c.body(null, 403);
  if (!(await owner(c.req.raw, c.env))) return c.body(null, 401);
  await next();
});
app.post("/api/admin/live", async (c) => {
  await lease(c.env);
  return c.body(null, 204);
});
app.post("/api/public/live", async (c) => {
  if (c.req.header("origin") !== c.env.ORIGIN) return c.body(null, 403);
  await lease(c.env);
  return c.body(null, 204);
});
app.get("/api/:scope{public|admin}/overview", async (c) => {
  const guest = c.req.param("scope") === "public";
  if (!guest && c.req.path !== "/api/admin/overview") return c.body(null, 403);
  const h = Number(c.req.query("hours") || 6);
  if (!intervals.includes(h)) return c.body(null, 400);
  const start = Date.now() - h * 3600000;
  const [rows, last, history] = await c.env.DB.batch<{
    body: string;
    gap?: number;
  }>([
    // Keep switching edges, outages and missing probes even for the 30-day view.
    c.env.DB.prepare(
      `WITH points AS (
      SELECT id, at, boot,
        json_extract(body,'$.state.pump') AS active,
        json_type(body,'$.state.furnace') AS furnace,
        json_type(body,'$.state.boiler') AS boiler
      FROM samples WHERE at>=?1
    ), edges AS (
      SELECT id,at, (lag(at) OVER w IS NULL OR at-lag(at) OVER w>150000 OR boot!=lag(boot) OVER w) AS gap,
        (active!=lag(active) OVER w OR furnace!=lag(furnace) OVER w OR boiler!=lag(boiler) OVER w) AS changed
      FROM points WINDOW w AS (ORDER BY id)
    ), kept AS (
      SELECT id, gap FROM edges WHERE gap OR changed
      UNION SELECT max(id),0 FROM points GROUP BY CAST(at/?2 AS INTEGER)
    ) SELECT samples.body, max(kept.gap) AS gap FROM kept JOIN samples USING(id) GROUP BY id ORDER BY id`,
    ).bind(start, h * 4000),
    c.env.DB.prepare("SELECT body FROM samples ORDER BY id DESC LIMIT 1"),
    c.env.DB.prepare(
      guest
        ? "SELECT 1 WHERE 0"
        : "SELECT * FROM audit ORDER BY at DESC LIMIT 24",
    ),
  ]);
  const samples: Sample[] = rows.results.map((row) => ({
    ...JSON.parse(row.body),
    gap: !!row.gap,
    bucket: h * 4000,
  }));
  const latest: Sample | null = last.results.length
    ? JSON.parse(last.results[0].body)
    : null;
  if (guest)
    return c.json({
      samples: samples.map(publicSample),
      last: latest && publicSample(latest),
    });
  return c.json({ samples, last: latest, events: history.results });
});
app.get("/ws/public", async (c) => {
  if (c.req.header("origin") !== c.env.ORIGIN) return c.body(null, 403);
  await lease(c.env);
  return hub(c.env).fetch("https://internal/public", {
    headers: { Upgrade: "websocket" },
  });
});
app.get("/ws/device", (c) => {
  if (!device(c.req.raw, c.env)) return c.body(null, 401);
  return hub(c.env).fetch("https://internal/device", {
    headers: { Upgrade: "websocket" },
  });
});
app.get("/ws/admin", async (c) => {
  if (c.req.header("origin") !== c.env.ORIGIN) return c.body(null, 403);
  const session = await owner(c.req.raw, c.env);
  if (!session) return c.body(null, 401);
  await lease(c.env);
  return hub(c.env).fetch("https://internal/admin", {
    headers: {
      Upgrade: "websocket",
      "x-session": session.session.id,
      "x-expiry": String(session.session.expiresAt.getTime()),
    },
  });
});
export default {
  fetch: app.fetch,
  async scheduled(_: ScheduledController, env: Env) {
    const now = Date.now();
    await env.DB.batch(
      ["samples", "audit"]
        .map((t) =>
          env.DB.prepare("DELETE FROM " + t + " WHERE at<?").bind(
            now - 30 * 86400000,
          ),
        )
        .concat(
          ["verification", "session"].map((t) =>
            env.DB.prepare("DELETE FROM " + t + " WHERE expiresAt<?").bind(now),
          ),
        ),
    );
  },
};
