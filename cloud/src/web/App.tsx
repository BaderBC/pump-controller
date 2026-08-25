import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import type { HistoryRange } from "../shared/types";
import { Diagnostics } from "./components/Diagnostics";
import { Header, Segmented } from "./components/Header";
import { Hero } from "./components/Hero";
import { StatTiles } from "./components/StatTiles";
import { TableView } from "./components/TableView";

import { usePersistent, useNow, useTheme } from "./lib/hooks";
import { strings, type Lang } from "./lib/i18n";
import { useLive } from "./lib/useLive";

// Recharts is by far the heaviest dependency; the status cards must not wait for it.
const TemperatureChart = lazy(() => import("./components/TemperatureChart"));

const RANGES: HistoryRange[] = ["1h", "6h", "24h", "7d", "30d"];
const VIEWS = ["chart", "table"] as const;

export default function App() {
  const [lang, setLang] = usePersistent<Lang>("lang", "pl", ["pl", "en"]);
  const [range, setRange] = usePersistent<HistoryRange>("range", "24h", RANGES);
  const [view, setView] = usePersistent<(typeof VIEWS)[number]>("view", "chart", VIEWS);
  const { theme, setTheme } = useTheme();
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
    document.title = state?.furnaceTemperature != null
      ? `${Math.round(state.furnaceTemperature)}° · ${title}`
      : title;
  }, [lang, state?.furnaceTemperature, title]);

  // The hero sparklines always show the last hour, whatever the chart shows.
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

      <main className="mx-auto flex max-w-5xl flex-col gap-3 px-4 pt-4 pb-12 sm:gap-4 sm:px-6 sm:pt-6">
        <Hero
          state={state}
          lang={lang}
          s={s}
          now={now}
          furnaceTrend={furnaceTrend}
          boilerTrend={boilerTrend}
        />

        {/* One filter row above the chart it scopes — and above the CSV it exports. */}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Segmented
            value={range}
            options={RANGES.map((r) => ({ value: r, label: s.ranges[r] }))}
            onChange={setRange}
            ariaLabel={s.chartSubtitle}
          />
          <div className="ml-auto flex items-center gap-1.5">
            <Segmented
              value={view}
              options={[
                { value: "chart", label: s.chartView },
                { value: "table", label: s.tableView },
              ]}
              onChange={setView}
              ariaLabel={s.chartView}
            />
            <a
              href={`/api/export.csv?range=${range}`}
              className="flex h-8 items-center rounded-full border border-hairline bg-surface px-3 text-xs font-medium text-ink-secondary transition-colors hover:text-ink"
            >
              CSV
            </a>
          </div>
        </div>

        <section className="card p-4 sm:p-5">
          <div className="mb-4 flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <h2 className="text-sm font-semibold">{s.chartTitle}</h2>
            <p className="text-xs text-ink-muted">{s.chartSubtitle}</p>
            {view === "chart" && (
              <div className="ml-auto flex items-center gap-4">
                <LegendChip color="var(--furnace)" label={s.furnace} />
                <LegendChip color="var(--boiler)" label={s.boiler} />
              </div>
            )}
          </div>

          {view === "chart" ? (
            <Suspense fallback={<ChartSkeleton label={s.loading} />}>
              <TemperatureChart history={history} lang={lang} s={s} loading={loadingHistory} />
            </Suspense>
          ) : (
            <TableView points={history?.points ?? []} lang={lang} s={s} />
          )}
        </section>

        <StatTiles state={state} lang={lang} s={s} />

        <Diagnostics state={state} lang={lang} s={s} />

        <footer className="mt-2 text-center text-xs text-ink-muted">
          {state?.deviceVersion ? `ESP32 v${state.deviceVersion}` : "ESP32"}
          {state?.localIP ? ` · ${state.localIP}` : ""}
        </footer>
      </main>
    </div>
  );
}

function ChartSkeleton({ label }: { label: string }) {
  return (
    <div className="flex h-[318px] items-center justify-center text-sm text-ink-muted">{label}</div>
  );
}

function LegendChip({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5 text-xs text-ink-secondary">
      <span className="h-0.5 w-4 rounded-full" style={{ background: color }} aria-hidden="true" />
      {label}
    </span>
  );
}
