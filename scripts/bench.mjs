import { readFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createPrivateKey, createPublicKey } from "node:crypto";
import { isIPv4 } from "node:net";
import { parseEnv } from "node:util";
import { createServer } from "node:https";
import { request } from "node:http";
import "./local.mjs";
process.umask(0o077);
const [action, host, device] = process.argv.slice(2);
if (!isIPv4(host) || !isIPv4(device))
  throw Error("Provide LAN addresses for Mac and ESP");
const vars = parseEnv(readFileSync(".dev.vars", "utf8"));
const tls = ".local/bench",
  signing = ".local/signing.pem";
if (!existsSync(signing))
  execFileSync("openssl", [
    "genpkey",
    "-algorithm",
    "ED25519",
    "-out",
    signing,
  ]);
if (
  !existsSync(tls + ".pem") ||
  !execFileSync("openssl", [
    "x509",
    "-noout",
    "-ext",
    "subjectAltName",
    "-in",
    tls + ".pem",
  ])
    .toString()
    .includes("IP Address:" + host + "\n")
) {
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "ec",
      "-pkeyopt",
      "ec_paramgen_curve:prime256v1",
      "-nodes",
      "-sha256",
      "-days",
      "365",
      "-keyout",
      tls + ".key",
      "-out",
      tls + ".pem",
      "-subj",
      "/CN=" + host,
      "-addext",
      "subjectAltName=DNS:" + host + ",IP:" + host,
      "-addext",
      "basicConstraints=critical,CA:TRUE",
    ],
    { stdio: "ignore" },
  );
}
if (action === "build") {
  const key = createPublicKey(createPrivateKey(readFileSync(signing)))
    .export({ type: "spki", format: "der" })
    .subarray(-32)
    .toString("hex");
  execFileSync("./firmware/build-image.sh", ["--features", "local-bench"], {
    stdio: "inherit",
    env: {
      ...process.env,
      PUMP_OTA_KEY: key,
      BENCH_TOKEN: vars.DEVICE_TOKEN,
      BENCH_ORIGIN: "https://" + host + ":8443",
    },
  });
} else if (action === "serve") {
  // Expose only device endpoints to the one USB bench board, never the dev server.
  const server = createServer({
    key: readFileSync(tls + ".key"),
    cert: readFileSync(tls + ".pem"),
  });
  function upstream(req) {
    return request({
      host: "127.0.0.1",
      port: Number(process.env.LOCAL_WORKER_PORT || 8787),
      path: req.url,
      method: req.method,
      headers: {
        authorization: req.headers.authorization || "",
        ...(req.url === "/ws/device"
          ? {
              upgrade: "websocket",
              connection: "Upgrade",
              "sec-websocket-key": req.headers["sec-websocket-key"],
              "sec-websocket-version": "13",
            }
          : {
              "content-type": "application/json",
              "content-length": req.headers["content-length"],
            }),
      },
    });
  }
  server.on("request", (req, res) => {
    if (
      req.socket.remoteAddress !== device ||
      req.url !== "/api/v1/telemetry" ||
      req.method !== "POST" ||
      !(Number(req.headers["content-length"]) <= 16384)
    )
      return res.writeHead(403).end();
    const to = upstream(req);
    to.on("response", (r) => {
      console.log("report", r.statusCode);
      res.writeHead(r.statusCode);
      r.pipe(res);
    });
    to.on("error", () => res.writeHead(502).end());
    req.pipe(to);
  });
  server.on("upgrade", (req, socket, head) => {
    if (
      req.socket.remoteAddress !== device ||
      req.url !== "/ws/device" ||
      req.method !== "GET"
    )
      return socket.destroy();
    const to = upstream(req);
    to.on("upgrade", (r, other, data) => {
      socket.write(
        "HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Accept: " +
          r.headers["sec-websocket-accept"] +
          "\r\n\r\n",
      );
      if (head.length) other.write(head);
      if (data.length) socket.write(data);
      socket.on("error", () => other.destroy());
      other.on("error", () => socket.destroy());
      socket.on("close", () => other.destroy());
      other.on("close", () => socket.destroy());
      socket.pipe(other).pipe(socket);
      console.log("device connected");
    });
    to.on("error", () => socket.destroy());
    to.on("response", (r) => {
      console.log("upgrade", r.statusCode);
      socket.destroy();
    });
    to.end();
  });
  server.on("tlsClientError", (e) => console.log("TLS:", e.code));
  server.listen(8443, host, () => console.log("Device relay ready"));
} else throw Error("Expected build or serve");
