import type { PumpState } from "../../shared/types";
import { duration, temperature } from "../lib/format";
import type { Lang, Strings } from "../lib/i18n";

/** Four numbers that answer "how did today go?" without reading the chart. */
export function StatTiles({ state, lang, s }: { state: PumpState | null; lang: Lang; s: Strings }) {
  const stats = state?.stats;

  const tiles = [
    { label: s.statRuntime, value: stats ? duration(stats.pumpSecondsToday, s) : "––" },
    { label: s.statCycles, value: stats ? String(stats.pumpCyclesToday) : "––" },
    {
      label: s.statFurnaceMax,
      value: stats?.furnaceMax != null ? `${temperature(stats.furnaceMax, lang)} °C` : "––",
    },
    {
      label: s.statBoilerRange,
      value:
        stats?.boilerMin != null && stats?.boilerMax != null
          ? `${temperature(stats.boilerMin, lang)} – ${temperature(stats.boilerMax, lang)} °C`
          : "––",
    },
  ];

  return (
    <section className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
      {tiles.map((tile) => (
        <article key={tile.label} className="card px-4 py-3.5 sm:px-5 sm:py-4">
          <p className="text-xs text-ink-muted">{tile.label}</p>
          <p className="mt-1 text-lg font-semibold tracking-tight whitespace-nowrap sm:text-2xl">
            {tile.value}
          </p>
        </article>
      ))}
    </section>
  );
}
