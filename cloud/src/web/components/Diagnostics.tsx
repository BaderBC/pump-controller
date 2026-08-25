import { useEffect, useState } from "react";
import type { PumpEvent, PumpState } from "../../shared/types";
import { dateTime, duration } from "../lib/format";
import type { Lang, Strings } from "../lib/i18n";

/**
 * Everything the firmware reports about itself. Collapsed by default — this is
 * the half of the panel that only matters when something misbehaves.
 */
export function Diagnostics({
  state,
  lang,
  s,
}: {
  state: PumpState | null;
  lang: Lang;
  s: Strings;
}) {
  const [open, setOpen] = useState(false);
  const [events, setEvents] = useState<PumpEvent[] | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const load = () =>
      fetch("/api/events?limit=12")
        .then((r) => r.json() as Promise<{ events: PumpEvent[] }>)
        .then((data) => !cancelled && setEvents(data.events))
        .catch(() => !cancelled && setEvents([]));
    void load();
    const timer = setInterval(load, 30_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [open]);

  const d = state?.diagnostics;
  const rows: Array<[string, string]> = [
    [s.version, state?.deviceVersion ? `v${state.deviceVersion}` : "––"],
    [s.localIp, state?.localIP ?? "––"],
    [s.watchdogRestarts, d ? String(d.watchdogRestarts) : "––"],
    [s.worstGap, d?.worstGapSeconds24h != null ? duration(d.worstGapSeconds24h, s) : s.none],
    [s.totalReports, d ? d.totalReports.toLocaleString(lang === "pl" ? "pl-PL" : "en-GB") : "––"],
    [s.storedSamples, d ? d.storedSamples.toLocaleString(lang === "pl" ? "pl-PL" : "en-GB") : "––"],
    [s.storedBuckets, d ? d.storedBuckets.toLocaleString(lang === "pl" ? "pl-PL" : "en-GB") : "––"],
    [s.clients, d ? String(d.connectedClients) : "––"],
  ];

  return (
    <details
      className="card group overflow-hidden"
      onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}
    >
      <summary className="press flex cursor-pointer list-none items-center px-4 py-3 text-[13px] font-medium text-ink-secondary marker:hidden active:bg-sunken sm:px-5">
        <span className="inline-flex items-center gap-2">
          <Chevron />
          {s.diagnostics}
        </span>
      </summary>

      <div className="grid gap-6 border-t border-hairline px-4 py-4 sm:grid-cols-2 sm:gap-8 sm:px-5">
        <dl className="space-y-2 text-[13px]">
          {rows.map(([label, value]) => (
            <div key={label} className="flex items-baseline justify-between gap-4">
              <dt className="text-ink-muted">{label}</dt>
              <dd className="text-right font-medium tnum">{value}</dd>
            </div>
          ))}
        </dl>

        <div>
          <h3 className="text-[13px] font-medium text-ink-secondary">{s.events}</h3>
          <ol className="mt-2 space-y-1.5 text-[13px]">
            {events?.length
              ? events.map((event, i) => (
                  <li key={`${event.t}-${i}`} className="flex items-baseline justify-between gap-4">
                    <span className="text-ink-secondary">
                      {s.eventKinds[event.kind] ?? event.kind}
                      {event.detail ? ` · ${event.detail}` : ""}
                    </span>
                    <span className="shrink-0 text-[11px] text-ink-muted tnum">
                      {dateTime(event.t, lang)}
                    </span>
                  </li>
                ))
              : <li className="text-ink-muted">{events === null ? s.loading : s.noEvents}</li>}
          </ol>
        </div>
      </div>
    </details>
  );
}

function Chevron() {
  return (
    <svg
      viewBox="0 0 16 16"
      className="size-3.5 transition-transform duration-200 group-open:rotate-90"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M6 3.5 10.5 8 6 12.5" />
    </svg>
  );
}
