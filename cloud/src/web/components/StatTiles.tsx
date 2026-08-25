import type { PumpState } from "../../shared/types";
import { duration, temperature } from "../lib/format";
import type { Lang, Strings } from "../lib/i18n";

/**
 * Today in four numbers. One grouped card split by hairlines rather than four
 * floating cards — the same information in roughly half the height.
 */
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
          ? `${temperature(stats.boilerMin, lang)} – ${temperature(stats.boilerMax, lang)}°`
          : "––",
    },
  ];

  return (
    <section className="card grid grid-cols-2 overflow-hidden lg:grid-cols-4">
      {tiles.map((tile, i) => (
        <article
          key={tile.label}
          className={`px-4 py-3 ${i % 2 === 1 ? "border-l border-hairline" : ""} ${
            i > 1 ? "border-t border-hairline" : ""
          } lg:border-t-0 lg:not-first:border-l lg:border-hairline`}
        >
          <p className="truncate text-[11px] text-ink-muted">{tile.label}</p>
          <p className="mt-0.5 text-base font-semibold tracking-tight whitespace-nowrap sm:text-lg">
            {tile.value}
          </p>
        </article>
      ))}
    </section>
  );
}
