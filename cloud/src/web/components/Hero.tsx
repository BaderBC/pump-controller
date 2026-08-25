import type { PumpState } from "../../shared/types";
import { duration, relativeTime, signedTemperature, temperature } from "../lib/format";
import type { Lang, Strings } from "../lib/i18n";
import { Sparkline } from "./Sparkline";

interface HeroProps {
  state: PumpState | null;
  lang: Lang;
  s: Strings;
  /** Browser time already corrected by the server skew. */
  now: number;
  furnaceTrend: number[];
  boilerTrend: number[];
}

export function Hero({ state, lang, s, now, furnaceTrend, boilerTrend }: HeroProps) {
  const stale = state?.health === "stale" || state?.health === "offline";

  return (
    <section className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
      <TemperatureCard
        label={s.furnace}
        color="var(--furnace)"
        value={state?.furnaceTemperature ?? null}
        min={state?.stats.furnaceMin ?? null}
        max={state?.stats.furnaceMax ?? null}
        trend={furnaceTrend}
        lang={lang}
        stale={stale}
      />
      <TemperatureCard
        label={s.boiler}
        color="var(--boiler)"
        value={state?.boilerTemperature ?? null}
        min={state?.stats.boilerMin ?? null}
        max={state?.stats.boilerMax ?? null}
        trend={boilerTrend}
        lang={lang}
        stale={stale}
      />
      <PumpCard state={state} lang={lang} s={s} now={now} />
    </section>
  );
}

interface TemperatureCardProps {
  label: string;
  color: string;
  value: number | null;
  min: number | null;
  max: number | null;
  trend: number[];
  lang: Lang;
  stale: boolean;
}

function TemperatureCard({ label, color, value, min, max, trend, lang, stale }: TemperatureCardProps) {
  return (
    <article className="card flex flex-col p-4 sm:p-6">
      <div className="flex items-center gap-2">
        <span className="size-2.5 shrink-0 rounded-full" style={{ background: color }} aria-hidden="true" />
        <h2 className="text-sm font-medium text-ink-secondary">{label}</h2>
      </div>

      <p
        className={`mt-3 flex items-baseline gap-1.5 transition-opacity ${stale ? "opacity-45" : ""}`}
      >
        <span className="text-[2.75rem] leading-[0.95] font-semibold tracking-tight sm:text-6xl">
          {temperature(value, lang)}
        </span>
        <span className="text-xl font-normal text-ink-muted sm:text-2xl">°C</span>
      </p>

      <div className="mt-auto pt-4 sm:pt-5">
        <Sparkline values={trend} color={color} label={label} />
        <p className="mt-2 text-xs text-ink-muted tnum">
          {min !== null && max !== null
            ? `${temperature(min, lang)}° – ${temperature(max, lang)}°`
            : " "}
        </p>
      </div>
    </article>
  );
}

function PumpCard({
  state,
  lang,
  s,
  now,
}: {
  state: PumpState | null;
  lang: Lang;
  s: Strings;
  now: number;
}) {
  const known = state !== null && state.lastReportAt !== null;
  const running = known && state.isPumpOn && state.health !== "offline";
  const color = running ? "var(--good)" : "var(--ink-muted)";

  return (
    <article className="card col-span-2 flex flex-col p-4 sm:p-6 lg:col-span-1">
      <div className="flex items-center gap-2">
        <span className="size-2.5 shrink-0 rounded-full border border-hairline-strong" aria-hidden="true" />
        <h2 className="text-sm font-medium text-ink-secondary">{s.pump}</h2>
      </div>

      <div className="mt-3 flex items-center gap-3">
        <span
          className={`relative flex size-4 items-center justify-center rounded-full ${running ? "pulse-ring" : ""}`}
          style={{ color }}
          aria-hidden="true"
        >
          <span className="size-3 rounded-full" style={{ background: color }} />
        </span>
        <p className="text-2xl leading-tight font-semibold sm:text-[1.75rem]">
          {!known ? s.pumpUnknown : running ? s.pumpRunning : s.pumpIdle}
        </p>
      </div>

      <dl className="mt-auto grid grid-cols-2 gap-3 pt-6 text-sm">
        <div>
          <dt className="text-xs text-ink-muted">{s.difference}</dt>
          <dd className="mt-0.5 text-lg font-medium whitespace-nowrap tnum">
            {signedTemperature(state?.delta ?? null, lang)}
            <span className="text-ink-muted"> °C</span>
          </dd>
        </div>
        <div>
          <dt className="text-xs text-ink-muted">{running ? s.runningFor : s.idleFor}</dt>
          <dd className="mt-0.5 text-lg font-medium whitespace-nowrap tnum">
            {known && state.pumpSince
              ? duration(Math.max(0, Math.round((now - state.pumpSince) / 1000)), s)
              : "––"}
          </dd>
        </div>
      </dl>

      <p className="mt-4 border-t border-hairline pt-3 text-xs text-ink-muted">
        {state?.lastReportAt
          ? `${s.lastUpdate}: ${relativeTime(now - state.lastReportAt, s)}`
          : s.waiting}
      </p>
    </article>
  );
}
