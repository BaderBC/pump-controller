import { useEffect, useRef, useState } from "react";
import { chunkSize, type Command } from "@boiler/protocol";
import { demo, type Data } from "./data";
export function usePanel(isDemo: boolean, hours: number, guest = false) {
  const scope = guest ? "public" : "admin";
  const [data, setData] = useState<Data>({
    last: null,
    samples: [],
    events: [],
  });
  const [connected, setConnected] = useState(false),
    [socketUp, online] = useState(false);
  const [lines, setLines] = useState<string[]>([]),
    [progress, setProgress] = useState<number | null>(null),
    [error, setError] = useState("");
  const [screenReply, setScreenReply] = useState("");
  const demoView = useRef(-1);
  const screenTimer = useRef(0);
  function feedback(label: string) {
    clearTimeout(screenTimer.current);
    setScreenReply(label);
    screenTimer.current = window.setTimeout(() => setScreenReply(""), 4500);
  }
  useEffect(() => () => clearTimeout(screenTimer.current), []);
  const socket = useRef<WebSocket | null>(null),
    transfer = useRef<{ file: File; id: string; offset: number } | null>(null);
  const range = useRef(hours);
  range.current = hours;
  const log = (msg: string) =>
    setLines((p) => [
      ...p.slice(-99),
      new Date().toLocaleTimeString("pl-PL") + "   " + msg,
    ]);
  const timer = useRef<number>(0);
  const cancel = () => {
    clearTimeout(timer.current);
    transfer.current = null;
    setProgress(null);
  };
  function command(name: Command, file?: File) {
    if (guest) return;
    const id = crypto.randomUUID();
    if (isDemo) {
      log("› " + name);
      if (name.startsWith("display.")) {
        const view = demoView.current;
        demoView.current =
          view < 0 || name === "display.home"
            ? 0
            : name === "display.press"
              ? -1
              : name === "display.menu"
                ? (view - (view % 2) + 2) % 6
                : view ^ 1;
        const title =
          [
            "Tarcze",
            "Temperatury",
            "Historia 1 h",
            "Historia 6 h",
            "Diagnostyka",
            "Szczegóły",
          ][demoView.current] ?? "Uśpiony";
        feedback("Demo · " + title);
        log("Ekran · " + title);
        return;
      }
      log(name === "wifi.scan" ? "Demo · Dom  −52 dBm" : "Demo · OK");
      return;
    }
    if (!connected || socket.current?.readyState !== 1) {
      setError("Brak połączenia ze sterownikiem");
      return;
    }
    if (file) {
      transfer.current = { file, id, offset: 0 };
      setProgress(0);
      timeout();
    }
    if (name === "ota.cancel") cancel();
    else if (transfer.current && !file) {
      setError("Poczekaj na zakończenie transferu.");
      return;
    }
    setError("");
    log("› " + name);
    socket.current.send(
      JSON.stringify({ type: "command", id, name, size: file?.size }),
    );
    setData((p) => ({
      ...p,
      events: [
        { id, action: name, result: "pending", at: Date.now() },
        ...p.events,
      ].slice(0, 24),
    }));
  }
  function timeout() {
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      cancel();
      setError("Przekroczono czas oczekiwania na potwierdzenie OTA.");
    }, 15000);
  }
  useEffect(() => {
    if (isDemo) {
      setData(demo(hours, Date.now()));
      setConnected(true);
      online(true);
      return;
    }
    const ac = new AbortController();
    fetch("/api/" + scope + "/overview?hours=" + hours, { signal: ac.signal })
      .then((r) => {
        if (r.status === 401) location.replace("/");
        if (!r.ok) throw Error();
        return r.json() as Promise<Data>;
      })
      .then((json: Data) => {
        json.events ??= [];
        setData((prev) =>
          prev.last && prev.last.at > (json.last?.at || 0)
            ? {
                ...json,
                last: prev.last,
                samples: [...json.samples, prev.last],
              }
            : json,
        );
      })
      .catch(() => {
        if (!ac.signal.aborted) setError("Nie można pobrać historii.");
      });
    return () => ac.abort();
  }, [hours, isDemo, socketUp]);
  useEffect(() => {
    if (isDemo) return;
    let active = true,
      tries = 0,
      retry = 0;
    function open() {
      if (!active || document.hidden || socket.current) return;
      const ws = new WebSocket(
        (location.protocol === "https:" ? "wss://" : "ws://") +
          location.host +
          "/ws/" +
          scope,
      );
      socket.current = ws;
      ws.onopen = () => {
        tries = 0;
        online(true);
        setError("");
      };
      ws.onmessage = async ({ data: raw }) => {
        if (socket.current !== ws) return;
        if (raw === "pong") return;
        const m = JSON.parse(raw);
        if (m.type === "link") {
          setConnected(m.connected);
          if (!m.connected) cancel();
        }
        if (m.type === "telemetry")
          setData((d) =>
            d.last && d.last.at >= m.sample.at
              ? d
              : {
                  ...d,
                  last: m.sample,
                  samples: [
                    ...d.samples.filter(
                      (s) =>
                        s.at > m.sample.at - range.current * 3600000 &&
                        s.at < m.sample.at,
                    ),
                    m.sample,
                  ],
                },
          );
        if (m.type === "log" || m.type === "reply") {
          log((m.ok === false ? "Błąd · " : "") + (m.message || "OK"));
          if (m.ok === false) setError(m.message);
          if (m.ok && m.type === "reply" && m.message?.startsWith("Ekran ·"))
            feedback(m.message);
          if (m.id)
            setData((d) => ({
              ...d,
              events: d.events.map((e) =>
                e.id === m.id ? { ...e, result: m.ok ? "ok" : "error" } : e,
              ),
            }));
          if (m.id && m.id === transfer.current?.id) {
            cancel();
            if (m.ok) setProgress(100);
          }
        }
        const t = transfer.current;
        if (m.type === "ack" && t?.id === m.id && t && t.offset === m.offset) {
          timeout();
          setProgress(Math.min(99, Math.floor((t.offset / t.file.size) * 100)));
          if (t.offset >= t.file.size) return;
          const chunk = await t.file
            .slice(t.offset, t.offset + chunkSize)
            .arrayBuffer();
          if (t !== transfer.current || ws.readyState !== 1) return;
          const payload = new Uint8Array(chunk.byteLength + 4);
          new DataView(payload.buffer).setUint32(0, t.offset);
          payload.set(new Uint8Array(chunk), 4);
          t.offset += chunk.byteLength;
          ws.send(payload);
        }
      };
      ws.onclose = (e) => {
        if (socket.current !== ws) return;
        socket.current = null;
        online(false);
        setConnected(false);
        cancel();
        if (e.code === 4003) {
          location.replace("/");
          return;
        }
        if (active && !document.hidden)
          retry = window.setTimeout(open, Math.min(30000, 1000 * 2 ** tries++));
      };
    }
    function refresh() {
      if (document.hidden && !transfer.current) socket.current?.close();
      else open();
    }
    document.addEventListener("visibilitychange", refresh);
    const keep = window.setInterval(async () => {
      if (socket.current?.readyState === 1) {
        socket.current.send("ping");
        try {
          const r = await fetch("/api/" + scope + "/live", { method: "POST" });
          if (r.status === 401) location.replace("/");
        } catch {
          socket.current?.close();
        }
      }
    }, 25000);
    open();
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", refresh);
      clearInterval(keep);
      clearTimeout(retry);
      clearTimeout(timer.current);
      socket.current?.close();
      socket.current = null;
    };
  }, [isDemo]);
  return {
    data,
    guest,
    connected,
    socketUp,
    screenReply,
    lines,
    command,
    progress,
    error,
    setError,
  };
}
export type Panel = ReturnType<typeof usePanel>;
