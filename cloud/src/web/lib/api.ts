import type { HistoryRange, HistoryResponse, PumpState } from "../../shared/types";

async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(path, { signal, headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`${path} → ${res.status}`);
  return (await res.json()) as T;
}

export const fetchState = (signal?: AbortSignal) => getJson<PumpState>("/api/state", signal);

export const fetchHistory = (range: HistoryRange, signal?: AbortSignal) =>
  getJson<HistoryResponse>(`/api/history?range=${range}`, signal);

export const liveUrl = () => {
  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${location.host}/api/live`;
};
