import { useCallback, useEffect, useRef, useState } from "react";
import type {
  HistoryRange,
  HistoryResponse,
  LiveMessage,
  PumpState,
} from "../../shared/types";
import { fetchHistory, fetchState, liveUrl } from "./api";

export type Connection = "connecting" | "live" | "polling" | "offline";

const RANGE_MS: Record<HistoryRange, number> = {
  "1h": 3600_000,
  "6h": 6 * 3600_000,
  "24h": 24 * 3600_000,
  "7d": 7 * 24 * 3600_000,
  "30d": 30 * 24 * 3600_000,
};

/** How often the chart is re-consolidated from the server. */
const HISTORY_REFRESH_MS = 120_000;
/** Poll interval used while the websocket is down. */
const POLL_MS = 15_000;
const PING_MS = 25_000;

interface Live {
  state: PumpState | null;
  history: HistoryResponse | null;
  connection: Connection;
  /** Server clock minus browser clock, so "x ago" is right on a skewed device. */
  clockSkewMs: number;
  loadingHistory: boolean;
  refresh: () => void;
}

export function useLive(range: HistoryRange): Live {
  const [state, setState] = useState<PumpState | null>(null);
  const [history, setHistory] = useState<HistoryResponse | null>(null);
  const [connection, setConnection] = useState<Connection>("connecting");
  const [loadingHistory, setLoadingHistory] = useState(true);
  const skewRef = useRef(0);
  const [clockSkewMs, setClockSkew] = useState(0);
  const rangeRef = useRef(range);
  rangeRef.current = range;

  const applyState = useCallback((next: PumpState) => {
    const skew = next.serverTime - Date.now();
    skewRef.current = skew;
    setClockSkew(skew);
    setState(next);
  }, []);

  const loadHistory = useCallback(
    async (target: HistoryRange, signal?: AbortSignal) => {
      setLoadingHistory(true);
      try {
        const next = await fetchHistory(target, signal);
        // A slow response for a range the user already left is dropped.
        if (rangeRef.current === target) setHistory(next);
      } catch {
        /* keep whatever is on screen; the next tick retries */
      } finally {
        if (rangeRef.current === target) setLoadingHistory(false);
      }
    },
    [],
  );

  const refresh = useCallback(() => {
    void loadHistory(rangeRef.current);
    void fetchState().then(applyState).catch(() => {});
  }, [applyState, loadHistory]);

  // History: on range change, on a timer, and whenever the tab comes back.
  useEffect(() => {
    const controller = new AbortController();
    void loadHistory(range, controller.signal);
    const timer = setInterval(() => {
      if (!document.hidden) void loadHistory(rangeRef.current);
    }, HISTORY_REFRESH_MS);
    const onVisible = () => {
      if (!document.hidden) void loadHistory(rangeRef.current);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [range, loadHistory]);

  // Live socket, with polling as the safety net.
  useEffect(() => {
    let socket: WebSocket | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;
    let closed = false;

    const startPolling = () => {
      if (pollTimer) return;
      pollTimer = setInterval(() => {
        if (document.hidden) return;
        fetchState()
          .then((next) => {
            applyState(next);
            setConnection((c) => (c === "live" ? c : "polling"));
          })
          .catch(() => setConnection("offline"));
      }, POLL_MS);
    };

    const stopPolling = () => {
      if (pollTimer) clearInterval(pollTimer);
      pollTimer = null;
    };

    const connect = () => {
      if (closed) return;
      setConnection((c) => (c === "live" ? "connecting" : c));
      let ws: WebSocket;
      try {
        ws = new WebSocket(liveUrl());
      } catch {
        startPolling();
        scheduleRetry();
        return;
      }
      socket = ws;

      ws.onopen = () => {
        attempt = 0;
        setConnection("live");
        stopPolling();
        pingTimer = setInterval(() => ws.readyState === WebSocket.OPEN && ws.send("ping"), PING_MS);
      };

      ws.onmessage = (event) => {
        let message: LiveMessage;
        try {
          message = JSON.parse(String(event.data)) as LiveMessage;
        } catch {
          return;
        }
        if (message.type === "state") {
          applyState(message.state);
        } else if (message.type === "sample") {
          applyState(message.state);
          appendSample(message.sample.t, message.sample.f, message.sample.b, message.sample.p);
        } else if (message.type === "event") {
          if (message.event.kind === "pump_on") openWindow(message.event.t);
          if (message.event.kind === "pump_off") closeWindow(message.event.t);
        }
      };

      const drop = () => {
        if (pingTimer) clearInterval(pingTimer);
        pingTimer = null;
        if (closed) return;
        startPolling();
        setConnection((c) => (c === "offline" ? c : "polling"));
        scheduleRetry();
      };
      ws.onclose = drop;
      ws.onerror = () => ws.close();
    };

    const scheduleRetry = () => {
      if (retryTimer || closed) return;
      const delay = Math.min(1000 * 2 ** attempt++, 20_000);
      retryTimer = setTimeout(() => {
        retryTimer = null;
        connect();
      }, delay);
    };

    // Seed the first paint without waiting for the socket handshake.
    fetchState().then(applyState).catch(() => setConnection("offline"));
    connect();

    const onVisible = () => {
      if (document.hidden) return;
      if (!socket || socket.readyState > WebSocket.OPEN) {
        attempt = 0;
        if (retryTimer) clearTimeout(retryTimer);
        retryTimer = null;
        connect();
      }
      fetchState().then(applyState).catch(() => {});
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      closed = true;
      document.removeEventListener("visibilitychange", onVisible);
      if (retryTimer) clearTimeout(retryTimer);
      if (pingTimer) clearInterval(pingTimer);
      stopPolling();
      socket?.close();
    };

    /** Live points are stitched onto the fetched series until the next refresh. */
    function appendSample(t: number, f: number, b: number, pumpOn: boolean) {
      setHistory((prev) => {
        if (!prev) return prev;
        const cutoff = t - RANGE_MS[prev.range];
        const points = [...prev.points.filter((p) => p.t >= cutoff && p.t < t), { t, f, b, p: pumpOn ? 1 : 0 }];
        const windows = prev.pumpWindows.filter((w) => w.to >= cutoff);
        const last = windows[windows.length - 1];
        if (pumpOn) {
          if (last && last.to >= t - 10 * 60_000) windows[windows.length - 1] = { ...last, to: t };
          else windows.push({ from: t, to: t });
        }
        return { ...prev, points, pumpWindows: windows, to: t };
      });
    }

    function openWindow(t: number) {
      setHistory((prev) =>
        prev ? { ...prev, pumpWindows: [...prev.pumpWindows, { from: t, to: t }] } : prev,
      );
    }

    function closeWindow(t: number) {
      setHistory((prev) => {
        if (!prev || prev.pumpWindows.length === 0) return prev;
        const windows = [...prev.pumpWindows];
        const last = windows[windows.length - 1];
        if (last.to <= t) windows[windows.length - 1] = { ...last, to: t };
        return { ...prev, pumpWindows: windows };
      });
    }
  }, [applyState]);

  return { state, history, connection, clockSkewMs, loadingHistory, refresh };
}
