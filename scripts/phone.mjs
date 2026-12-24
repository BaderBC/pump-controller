// LAN-only, read-only view. This process has no auth cookies, tokens, D1 or DO bindings.
import { createServer } from "node:http";
import { networkInterfaces } from "node:os";
import { WebSocket, WebSocketServer } from "ws";
import { BlockList } from "node:net";
const host = process.argv[2];
const net = Object.values(networkInterfaces())
  .flat()
  .find((n) => n.address === host && n.family === "IPv4");
if (!net || !/^192\.168\.|^10\.|^172\.(1[6-9]|2\d|3[01])\./.test(host))
  throw Error("Use an IPv4 address on your private LAN");
const subnet = new BlockList();
subnet.addSubnet(host, Number(net.cidr.split("/")[1]));
const origin = "http://" + host + ":8788";
const local = "http://localhost:8787";
function allowed(req) {
  return (
    req.headers.host === host + ":8788" &&
    subnet.check(req.socket.remoteAddress)
  );
}
const server = createServer(async (req, res) => {
  if (!allowed(req)) return res.writeHead(403).end();
  const path = req.url;
  const asset =
    /^\/(demo|mark\.svg|assets\/[a-zA-Z0-9_-]+\.(js|css|woff2))?$/.test(path);
  const overview = /^\/api\/public\/overview(\?hours=(1|6|24|168|720))?$/.test(
    path,
  );
  const live =
    req.method === "POST" &&
    path === "/api/public/live" &&
    req.headers.origin === origin;
  if (!live && !(req.method === "GET" && (asset || overview)))
    return res.writeHead(404).end();
  try {
    const result = await fetch(local + path, {
      method: req.method,
      redirect: "error",
      headers: { Origin: local, ...(asset ? { Accept: "text/html,*/*" } : {}) },
    });
    if (!result.ok) return res.writeHead(502).end();
    res.writeHead(result.status, {
      "Content-Type":
        result.headers.get("content-type") || "application/octet-stream",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "frame-ancestors 'none'",
    });
    res.end(Buffer.from(await result.arrayBuffer()));
  } catch {
    res.writeHead(503).end();
  }
});
const clients = new WebSocketServer({ noServer: true, maxPayload: 16 });
server.on("upgrade", (req, socket, head) => {
  if (
    !allowed(req) ||
    req.headers.origin !== origin ||
    req.url !== "/ws/public"
  )
    return socket.destroy();
  clients.handleUpgrade(req, socket, head, (down) => {
    const up = new WebSocket("ws://127.0.0.1:8787/ws/public", {
      origin: local,
    });
    down.on("message", (msg, binary) => {
      if (binary || msg.toString() !== "ping") down.close(1008);
      else down.send("pong");
    });
    up.on("message", (msg) => {
      if (down.readyState === 1) down.send(msg.toString());
    });
    down.on("error", () => up.terminate());
    up.on("error", () => down.terminate());
    down.on("close", () => up.terminate());
    up.on("close", () => down.close());
  });
});
server.listen(8788, host, () => console.log("Public LAN view:", origin));
