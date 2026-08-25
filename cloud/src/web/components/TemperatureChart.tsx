import { useMemo } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { HistoryPoint, HistoryResponse } from "../../shared/types";
import { axisLabel, dateTime, temperature } from "../lib/format";
import type { Lang, Strings } from "../lib/i18n";

/** Left inset of the plot area — the pump lane below has to line up with it. */
const RIGHT_INSET = 10;

interface Props {
  history: HistoryResponse | null;
  lang: Lang;
  s: Strings;
  loading: boolean;
  /** Phone-sized: shorter plot, narrower axis gutter, fewer ticks. */
  compact: boolean;
}

export function TemperatureChart({ history, lang, s, loading, compact }: Props) {
  const axisWidth = compact ? 32 : 44;
  const plotHeight = compact ? 200 : 270;
  const points = history?.points ?? [];
  const from = history?.from ?? Date.now() - 3600_000;
  const to = history?.to ?? Date.now();
  const span = to - from;

  const yDomain = useMemo(() => domainFor(points), [points]);
  const ticks = useMemo(() => timeTicks(from, to, compact), [from, to, compact]);

  if (points.length === 0) {
    return (
      <div
        className="flex items-center justify-center text-sm text-ink-muted"
        style={{ height: plotHeight + 30 }}
      >
        {loading ? s.loading : s.noData}
      </div>
    );
  }

  return (
    <div className={loading ? "opacity-60 transition-opacity" : "transition-opacity"}>
      <ResponsiveContainer width="100%" height={plotHeight}>
        <ComposedChart data={points} margin={{ top: 8, right: RIGHT_INSET, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="furnaceFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--furnace)" stopOpacity="0.22" />
              <stop offset="100%" stopColor="var(--furnace)" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="boilerFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--boiler)" stopOpacity="0.22" />
              <stop offset="100%" stopColor="var(--boiler)" stopOpacity="0" />
            </linearGradient>
          </defs>

          <CartesianGrid vertical={false} stroke="var(--grid)" strokeWidth={1} />

          <XAxis
            dataKey="t"
            type="number"
            scale="time"
            domain={[from, to]}
            ticks={ticks}
            tickFormatter={(value: number) => axisLabel(value, span, lang)}
            tickLine={false}
            axisLine={{ stroke: "var(--axis)" }}
            tick={{ fill: "var(--ink-muted)", fontSize: compact ? 10 : 11 }}
            tickMargin={8}
            minTickGap={compact ? 24 : 16}
          />
          <YAxis
            width={axisWidth}
            domain={yDomain}
            tickFormatter={(value: number) => `${value}°`}
            tickLine={false}
            axisLine={false}
            tick={{ fill: "var(--ink-muted)", fontSize: compact ? 10 : 11 }}
            tickCount={compact ? 4 : 5}
          />

          <Tooltip
            cursor={{ stroke: "var(--axis)", strokeWidth: 1 }}
            isAnimationActive={false}
            offset={12}
            wrapperStyle={{ outline: "none", zIndex: 20 }}
            content={(props) => (
              <ChartTooltip
                active={props.active}
                point={
                  (props.payload?.[0]?.payload as HistoryPoint | undefined) ?? undefined
                }
                lang={lang}
                s={s}
              />
            )}
          />

          <Area
            type="monotone"
            dataKey="f"
            name={s.furnace}
            stroke="var(--furnace)"
            strokeWidth={2}
            fill="url(#furnaceFill)"
            dot={false}
            activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--surface)" }}
            isAnimationActive={false}
            connectNulls
          />
          <Area
            type="monotone"
            dataKey="b"
            name={s.boiler}
            stroke="var(--boiler)"
            strokeWidth={2}
            fill="url(#boilerFill)"
            dot={false}
            activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--surface)" }}
            isAnimationActive={false}
            connectNulls
          />
        </ComposedChart>
      </ResponsiveContainer>

      <PumpLane
        windows={history?.pumpWindows ?? []}
        from={from}
        to={to}
        s={s}
        axisWidth={axisWidth}
      />
    </div>
  );
}

/** The on/off lane under the plot — the same time axis, one bit of information. */
function PumpLane({
  windows,
  from,
  to,
  s,
  axisWidth,
}: {
  windows: Array<{ from: number; to: number }>;
  from: number;
  to: number;
  s: Strings;
  axisWidth: number;
}) {
  const span = to - from || 1;
  const pct = (value: number) => `${((value / span) * 100).toFixed(3)}%`;

  return (
    <div className="mt-2.5" style={{ paddingLeft: axisWidth, paddingRight: RIGHT_INSET }}>
      <div className="relative h-2 w-full overflow-hidden rounded-full bg-sunken">
        {windows.map((w) => {
          const start = Math.max(w.from, from);
          const end = Math.min(w.to, to);
          if (end <= start) return null;
          return (
            <span
              key={`${w.from}-${w.to}`}
              className="absolute inset-y-0 rounded-full bg-ink-secondary"
              style={{ left: pct(start - from), width: `max(2px, ${pct(end - start)})` }}
            />
          );
        })}
      </div>
      <p className="mt-1.5 text-[11px] text-ink-muted">{s.pumpLane}</p>
    </div>
  );
}

function ChartTooltip({
  active,
  point,
  lang,
  s,
}: {
  active?: boolean;
  point?: HistoryPoint;
  lang: Lang;
  s: Strings;
}) {
  if (!active || !point) return null;

  return (
    <div className="card px-2.5 py-2 text-[13px] shadow-lg">
      <p className="text-[11px] text-ink-muted tnum">{dateTime(point.t, lang)}</p>
      <ul className="mt-1.5 space-y-1">
        <TooltipRow color="var(--furnace)" label={s.furnace} value={point.f} lang={lang} />
        <TooltipRow color="var(--boiler)" label={s.boiler} value={point.b} lang={lang} />
      </ul>
      <p className="mt-1.5 border-t border-hairline pt-1.5 text-[11px] text-ink-secondary">
        {s.pump}: {point.p >= 0.995 ? "100%" : point.p <= 0.005 ? "0%" : `${Math.round(point.p * 100)}%`}
      </p>
    </div>
  );
}

function TooltipRow({
  color,
  label,
  value,
  lang,
}: {
  color: string;
  label: string;
  value: number | null | undefined;
  lang: Lang;
}) {
  return (
    <li className="flex items-center gap-2">
      <span className="h-0.5 w-3 shrink-0 rounded-full" style={{ background: color }} aria-hidden="true" />
      <span className="text-ink-secondary">{label}</span>
      <span className="ml-auto font-medium tnum">{temperature(value, lang)} °C</span>
    </li>
  );
}

/** A padded, rounded y-range — never a domain that clips the trace. */
function domainFor(points: HistoryPoint[]): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (const p of points) {
    for (const v of [p.fMin ?? p.f, p.fMax ?? p.f, p.bMin ?? p.b, p.bMax ?? p.b]) {
      if (v === null || v === undefined || !Number.isFinite(v)) continue;
      if (v < min) min = v;
      if (v > max) max = v;
    }
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 100];
  if (max - min < 4) {
    const mid = (min + max) / 2;
    min = mid - 2;
    max = mid + 2;
  }
  return [Math.floor((min - 2) / 5) * 5, Math.ceil((max + 2) / 5) * 5];
}

/** Ticks on round local-time boundaries rather than wherever the data starts. */
function timeTicks(from: number, to: number, compact: boolean): number[] {
  const span = to - from;
  const base =
    span <= 3600_000
      ? 600_000
      : span <= 6 * 3600_000
        ? 3600_000
        : span <= 26 * 3600_000
          ? 4 * 3600_000
          : span <= 8 * 24 * 3600_000
            ? 24 * 3600_000
            : 5 * 24 * 3600_000;
  // Half as many labels on a phone; they collide otherwise.
  const step = compact ? base * 2 : base;

  const offset = new Date().getTimezoneOffset() * 60_000;
  const ticks: number[] = [];
  for (let t = Math.ceil((from - offset) / step) * step + offset; t <= to; t += step) {
    ticks.push(t);
  }
  return ticks;
}

// Default export so App can lazy-load the chart (and Recharts) after first paint.
export default TemperatureChart;
