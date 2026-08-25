import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import type { HistoryRange } from "../shared/types";
import { Diagnostics } from "./components/Diagnostics";
import { Header, Segmented } from "./components/Header";
import { StatTiles } from "./components/StatTiles";
import { StatusCard } from "./components/StatusCard";
import { TableView } from "./components/TableView";
import { useMedia, useNow, usePersistent, useTheme } from "./lib/hooks";
import { strings, type Lang } from "./lib/i18n";
import { useLive } from "./lib/useLive";

// Recharts is by far the heaviest dependency; the status card must not wait for it.
const TemperatureChart = lazy(() => import("./components/TemperatureChart"));

const RANGES: HistoryRange[] = ["1h", "6h", "24h", "7d", "30d"];
const VIEWS = ["chart", "table"] as const;

export default function App() {
  const [lang, setLang] = usePersistent<Lang>("lang", "pl", ["pl", "en"]);
  const [range, setRange] = usePersistent<HistoryRange>("range", "24h", RANGES);
  const [view, setView] = usePersistent<(typeof VIEWS)[number]>("view", "chart", VIEWS);
  const { theme, setTheme } = useTheme();
  const compact = useMedia("(max-width: 639px)");
  const s = strings(lang);

  const { state, history, connection, clockSkewMs, loadingHistory } = useLive(range);
  const tick = useNow(1000);
  const now = tick + clockSkewMs;

  const [title, setTitle] = useState<string>(s.title);
  useEffect(() => {
    fetch("/api/config")
      .then((r) => r.json() as Promise<{ title?: string }>)
      .then((config) => config.title && setTitle(config.title))
      .catch(() => {});
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.title =
      state?.furnaceTemperature != null
        ? `${Math.round(state.furnaceTemperature)}° · ${title}`
        : title;
  }, [lang, state?.furnaceTemperature, title]);

  // The status sparklines always show the last hour, whatever the chart shows.
  const { furnaceTrend, boilerTrend } = useMemo(() => {
    const cutoff = Date.now() - 3600_000;
    const recent = (history?.points ?? []).filter((p) => p.t >= cutoff).slice(-90);
    return {
      furnaceTrend: recent.map((p) => p.f).filter((v): v is number => v !== null),
      boilerTrend: recent.map((p) => p.b).filter((v): v is number => v !== null),
    };
  }, [history]);

  return (
    <div className="min-h-dvh">
      <Header
        title={title}
        state={state}
        connection={connection}
        s={s}
        lang={lang}
        onLang={setLang}
        theme={theme}
        onTheme={setTheme}
      />

      <main className="safe-x safe-bottom mx-auto flex max-w-3xl flex-col gap-2.5 px-3 pt-3 sm:gap-4 sm:px-5 sm:pt-4">
        <StatusCard
          state={state}
          lang={lang}
          s={s}
          now={now}
          furnaceTrend={furnaceTrend}
          boilerTrend={boilerTrend}
        />

        {/* One filter row above the chart it scopes; it scrolls edge to edge on a phone. */}
        <div className="no-scrollbar -mx-3 overflow-x-auto px-3 sm:mx-0 sm:px-0">
          <Segmented
            value={range}
            options={RANGES.map((r) => ({ value: r, label: s.ranges[r] }))}
            onChange={setRange}
            ariaLabel={s.chartSubtitle}
          />
        </div>

        <section className="card p-3 sm:p-4">
          <div className="mb-2.5 flex flex-wrap items-center gap-x-3 gap-y-2">
            {/* On a phone the legend names the series; the heading would only repeat it. */}
            <h2 className="hidden text-[13px] font-semibold sm:block">{s.chartTitle}</h2>

            {view === "chart" && (
              <div className="flex items-center gap-3">
                <LegendChip color="var(--furnace)" label={s.furnace} />
                <LegendChip color="var(--boiler)" label={s.boiler} />
              </div>
            )}

            <div className="ml-auto flex items-center gap-1.5">
              <Segmented
                value={view}
                options={[
                  { value: "chart", label: s.chartView },
                  { value: "table", label: s.tableView },
                ]}
                onChange={setView}
                ariaLabel={s.chartView}
                size="sm"
              />
              <a
                href={`/api/export.csv?range=${range}`}
                title={s.downloadCsv}
                aria-label={s.downloadCsv}
                className="press flex size-8 items-center justify-center rounded-full border border-hairline text-ink-secondary active:bg-sunken"
              >
                <DownloadIcon />
              </a>
            </div>
          </div>

          {view === "chart" ? (
            <Suspense fallback={<ChartSkeleton label={s.loading} compact={compact} />}>
              <TemperatureChart
                history={history}
                lang={lang}
                s={s}
                loading={loadingHistory}
                compact={compact}
              />
            </Suspense>
          ) : (
            <TableView points={history?.points ?? []} lang={lang} s={s} />
          )}
        </section>

        <StatTiles state={state} lang={lang} s={s} />

        <Diagnostics state={state} lang={lang} s={s} />

        <footer className="pt-1 text-center text-[11px] text-ink-muted">
          {state?.deviceVersion ? `ESP32 v${state.deviceVersion}` : "ESP32"}
          {state?.localIP ? ` · ${state.localIP}` : ""}
        </footer>
      </main>
    </div>
  );
}

function ChartSkeleton({ label, compact }: { label: string; compact: boolean }) {
  return (
    <div
      className="flex items-center justify-center text-sm text-ink-muted"
      style={{ height: compact ? 230 : 300 }}
    >
      {label}
    </div>
  );
}

function LegendChip({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5 text-[11px] text-ink-secondary">
      <span className="h-0.5 w-3.5 rounded-full" style={{ background: color }} aria-hidden="true" />
      {label}
    </span>
  );
}

const DownloadIcon = () => (
  <svg
    viewBox="0 0 20 20"
    className="size-4"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M10 3.5v9m0 0 3.2-3.2M10 12.5 6.8 9.3M4 15.5h12" />
  </svg>
);
