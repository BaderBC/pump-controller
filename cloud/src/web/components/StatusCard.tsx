import type { PumpState } from "../../shared/types";
import { duration, relativeTime, signedTemperature, temperature } from "../lib/format";
import type { Lang, Strings } from "../lib/i18n";
import { Sparkline } from "./Sparkline";

interface Props {
  state: PumpState | null;
  lang: Lang;
  s: Strings;
  /** Browser time already corrected by the server skew. */
  now: number;
  furnaceTrend: number[];
  boilerTrend: number[];
}

/**
 * The whole answer in one card: both temperatures, what the pump is doing, and
 * how fresh that is. Sized so it clears the fold on a phone with the chart
 * already peeking underneath.
 */
export function StatusCard({ state, lang, s, now, furnaceTrend, boilerTrend }: Props) {
  const known = state !== null && state.lastReportAt !== null;
  // Only a real outage dims the readings. The firmware reports on change, so a
  // few quiet minutes is normal and the header pill already says so.
  const stale = state?.health === "offline";
  const running = known && state.isPumpOn && state.health !== "offline";
  const pumpColor = running ? "var(--good)" : "var(--ink-muted)";

  return (
    <section className="card overflow-hidden">
      <div className="grid grid-cols-2">
        <Reading
          label={s.furnace}
          color="var(--furnace)"
          value={state?.furnaceTemperature ?? null}
          min={state?.stats.furnaceMin ?? null}
          max={state?.stats.furnaceMax ?? null}
          trend={furnaceTrend}
          lang={lang}
          stale={stale}
        />
        <Reading
          label={s.boiler}
          color="var(--boiler)"
          value={state?.boilerTemperature ?? null}
          min={state?.stats.boilerMin ?? null}
          max={state?.stats.boilerMax ?? null}
          trend={boilerTrend}
          lang={lang}
          stale={stale}
          divider
        />
      </div>

      <div className="border-t border-hairline px-4 py-2.5 sm:px-5">
        <div className="flex items-center gap-2.5">
          <span
            className={`relative flex size-3 shrink-0 items-center justify-center rounded-full ${
              running ? "pulse-ring" : ""
            }`}
            style={{ color: pumpColor }}
            aria-hidden="true"
          >
            <span className="size-3 rounded-full" style={{ background: pumpColor }} />
          </span>

          <p className="min-w-0 flex-1 truncate text-base font-semibold sm:text-lg">
            {!known ? s.pumpUnknown : running ? s.pumpRunning : s.pumpIdle}
          </p>

          <p
            title={s.difference}
            className="shrink-0 text-base font-medium whitespace-nowrap tnum sm:text-lg"
          >
            <span className="text-ink-muted">Δ </span>
            {signedTemperature(state?.delta ?? null, lang)}
            <span className="text-ink-muted"> °C</span>
          </p>
        </div>

        {/* State age and report age on one muted line — the detail, not the headline. */}
        <p className="mt-0.5 truncate pl-[22px] text-[11px] text-ink-muted">
          {known && state.pumpSince
            ? `${duration(Math.max(0, Math.round((now - state.pumpSince) / 1000)), s)} · `
            : ""}
          {state?.lastReportAt
            ? `${s.lastUpdate}: ${relativeTime(now - state.lastReportAt, s)}`
            : s.waiting}
        </p>
      </div>

    </section>
  );
}

function Reading({
  label,
  color,
  value,
  min,
  max,
  trend,
  lang,
  stale,
  divider,
}: {
  label: string;
  color: string;
  value: number | null;
  min: number | null;
  max: number | null;
  trend: number[];
  lang: Lang;
  stale: boolean;
  divider?: boolean;
}) {
  return (
    <div className={`px-4 pt-3 pb-3.5 sm:px-5 sm:pt-4 ${divider ? "border-l border-hairline" : ""}`}>
      <div className="flex items-center gap-1.5">
        <span className="size-2 shrink-0 rounded-full" style={{ background: color }} aria-hidden="true" />
        <h2 className="truncate text-xs font-medium text-ink-secondary">{label}</h2>
      </div>

      <p className={`mt-1 flex items-baseline gap-1 ${stale ? "opacity-40" : ""}`}>
        <span className="text-[2.5rem] leading-none font-semibold tracking-tight sm:text-5xl">
          {temperature(value, lang)}
        </span>
        <span className="text-base font-normal text-ink-muted">°C</span>
      </p>

      <div className="mt-2.5">
        <Sparkline values={trend} color={color} label={label} />
      </div>

      <p className="mt-1 text-[11px] text-ink-muted tnum">
        {min !== null && max !== null
          ? `${temperature(min, lang)}° – ${temperature(max, lang)}°`
          : " "}
      </p>
    </div>
  );
}
