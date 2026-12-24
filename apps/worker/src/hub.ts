import { DurableObject } from "cloudflare:workers";
import {
  chunkSize,
  reply,
  request,
  publicSample,
  type Sample,
} from "@boiler/protocol";
import type { Env } from "./auth";

type Transfer = {
  id: string;
  size: number;
  offset: number;
  waiting: boolean;
  expires: number;
};
type Meta = {
  role: "device" | "admin" | "public";
  session?: string;
  expiry?: number;
  logs?: boolean;
  ota?: Transfer;
};
function send(ws: WebSocket, data: unknown) {
  if (ws.readyState === 1) ws.send(JSON.stringify(data));
}
export class DeviceHub extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair("ping", "pong"),
    );
  }
  private clients(role: Meta["role"]) {
    return this.ctx.getWebSockets(role).filter((s) => {
      if (s.readyState !== 1) return false;
      if (role === "admin" && s.deserializeAttachment().expiry <= Date.now()) {
        s.close(4003, "Expired");
        return false;
      }
      return true;
    });
  }
  private link(connected: boolean) {
    for (const s of [...this.clients("admin"), ...this.clients("public")])
      send(s, { type: "link", connected });
  }
  async fetch(req: Request) {
    const path = new URL(req.url).pathname;
    if (path === "/logout") {
      const session = await req.text();
      for (const ws of this.clients("admin"))
        if (ws.deserializeAttachment().session === session)
          ws.close(4003, "Signed out");
      return new Response(null, { status: 204 });
    }
    if (path === "/sample") {
      const sample = await req.json<Sample>();
      for (const admin of this.clients("admin"))
        send(admin, { type: "telemetry", sample });
      const filtered = publicSample(sample);
      for (const guest of this.clients("public"))
        send(guest, { type: "telemetry", sample: filtered });
      return new Response(null, { status: 204 });
    }
    const role =
      path === "/device" ? "device" : path === "/public" ? "public" : "admin";
    if (role === "device")
      for (const s of this.clients(role)) s.close(4001, "Reconnected");
    const [client, socket] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(socket, [role]);
    socket.serializeAttachment({
      role,
      session: req.headers.get("x-session"),
      expiry: Number(req.headers.get("x-expiry")),
    });
    if (role !== "device")
      send(socket, {
        type: "link",
        connected: this.clients("device").length > 0,
      });
    else this.link(true);
    return new Response(null, { status: 101, webSocket: client });
  }
  async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer) {
    const meta: Meta = ws.deserializeAttachment();
    if (meta.role === "public") {
      ws.close(1008, "Read only");
      return;
    }
    if (meta.role === "admin" && data instanceof ArrayBuffer) {
      const t = meta.ota,
        device = this.clients("device")[0];
      if (
        !device ||
        !t ||
        !meta.expiry ||
        Date.now() >= meta.expiry ||
        t.waiting ||
        Date.now() > t.expires ||
        data.byteLength <= 4 ||
        data.byteLength > chunkSize + 4 ||
        new DataView(data).getUint32(0) !== t.offset ||
        t.offset + data.byteLength - 4 > t.size
      ) {
        ws.close(4002, "Invalid transfer");
        return;
      }
      t.offset += data.byteLength - 4;
      t.waiting = true;
      ws.serializeAttachment(meta);
      device.send(data);
      return;
    }
    if (typeof data !== "string" || data.length > 8192) {
      ws.close(1009, "Message too large");
      return;
    }
    let msg: unknown;
    try {
      msg = JSON.parse(data);
    } catch {
      return;
    }
    if (meta.role === "device") {
      const event = reply.safeParse(msg);
      if (!event.success) return;
      const m = event.data;
      for (const admin of this.clients("admin")) {
        const a: Meta = admin.deserializeAttachment();
        if (m.type === "log" && !a.logs) continue;
        if (m.type === "ack") {
          if (!a.ota || a.ota.id !== m.id || a.ota.offset !== m.offset)
            continue;
          a.ota.waiting = false;
          admin.serializeAttachment(a);
        }
        if (m.type === "reply" && m.id && a.ota?.id === m.id) {
          delete a.ota;
          admin.serializeAttachment(a);
        }
        send(admin, m);
      }
      if (m.type === "reply" && m.id)
        await this.env.DB.prepare("UPDATE audit SET result=? WHERE id=?")
          .bind(m.ok ? "ok" : "error", m.id)
          .run();
      return;
    }
    const command = request.safeParse(msg);
    if (!command.success) return;
    const cmd = command.data;
    const fail = (message: string) =>
      send(ws, { type: "reply", id: cmd.id, ok: false, message });
    const session = await this.env.DB.prepare(
      "SELECT createdAt FROM session WHERE id=? AND expiresAt>?",
    )
      .bind(meta.session, Date.now())
      .first<{ createdAt: number }>();
    if (!session) {
      ws.close(4003, "Session expired");
      return;
    }
    if (
      ["ota.install", "device.restart"].includes(cmd.name) &&
      Date.now() - session.createdAt > 600000
    )
      return fail("Zaloguj się ponownie, aby potwierdzić operację.");
    const device = this.clients("device")[0];
    if (!device) return fail("Sterownik jest offline");
    const uploading = this.clients("admin").find(
      (s) => (s.deserializeAttachment().ota?.expires || 0) > Date.now(),
    );
    if (uploading && (cmd.name !== "ota.cancel" || ws !== uploading))
      return fail("Trwa aktualizacja sterownika");
    if (cmd.name === "ota.install") {
      if (!cmd.size) return fail("Brak rozmiaru obrazu");
      meta.ota = {
        id: cmd.id,
        size: cmd.size,
        offset: 0,
        waiting: true,
        expires: Date.now() + 180000,
      };
    }
    if (cmd.name === "ota.cancel") delete meta.ota;
    if (cmd.name.startsWith("logs.")) meta.logs = cmd.name === "logs.subscribe";
    ws.serializeAttachment(meta);
    const now = Date.now();
    const result = await this.env.DB.prepare(
      "INSERT OR IGNORE INTO audit(id,at,action,result) VALUES(?,?,?,?)",
    )
      .bind(cmd.id, now, cmd.name, "pending")
      .run();
    if (!result.meta.changes) return fail("Powtórzona komenda");
    send(device, { ...cmd, expires: Math.floor(now / 1000) + 15 });
  }
  async webSocketClose(ws: WebSocket) {
    const m: Meta = ws.deserializeAttachment();
    if (m.role === "device" && !this.clients("device").length) {
      for (const admin of this.clients("admin")) {
        const a: Meta = admin.deserializeAttachment();
        if (a.ota) {
          delete a.ota;
          admin.serializeAttachment(a);
        }
      }
      this.link(false);
    }
    if (m.role === "admin") {
      if (m.ota || m.logs) {
        const device = this.clients("device")[0];
        for (const name of [
          m.ota ? "ota.cancel" : "",
          m.logs ? "logs.unsubscribe" : "",
        ])
          if (device && name)
            send(device, {
              type: "command",
              id: crypto.randomUUID(),
              name,
              expires: Math.floor(Date.now() / 1000) + 15,
            });
      }
    }
    if (
      m.role !== "device" &&
      !this.clients("admin").length &&
      !this.clients("public").length
    )
      await this.env.DB.prepare("DELETE FROM live").run();
  }
  webSocketError(ws: WebSocket) {
    return this.webSocketClose(ws);
  }
}
