import type { HistoryPoint } from "../../shared/types";
import { dateTime, temperature } from "../lib/format";
import type { Lang, Strings } from "../lib/i18n";

/** The WCAG-clean twin of the chart: every plotted value, readable as text. */
export function TableView({
  points,
  lang,
  s,
}: {
  points: HistoryPoint[];
  lang: Lang;
  s: Strings;
}) {
  const rows = [...points].reverse().slice(0, 400);

  if (rows.length === 0) {
    return <p className="py-16 text-center text-sm text-ink-muted">{s.noData}</p>;
  }

  return (
    <div className="no-scrollbar max-h-[58vh] overflow-auto rounded-xl border border-hairline sm:max-h-[440px]">
      <table className="w-full border-collapse text-[13px]">
        <thead className="sticky top-0 bg-sunken text-left text-[11px] text-ink-secondary">
          <tr>
            <th scope="col" className="px-2.5 py-1.5 font-medium">{s.time}</th>
            <th scope="col" className="px-2.5 py-1.5 text-right font-medium">{s.furnace}</th>
            <th scope="col" className="px-2.5 py-1.5 text-right font-medium">{s.boiler}</th>
            <th scope="col" className="px-2.5 py-1.5 text-right font-medium">{s.pump}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.t} className="border-t border-hairline">
              <td className="px-2.5 py-1.5 text-ink-secondary tnum">{dateTime(p.t, lang)}</td>
              <td className="px-2.5 py-1.5 text-right tnum">{temperature(p.f, lang)}</td>
              <td className="px-2.5 py-1.5 text-right tnum">{temperature(p.b, lang)}</td>
              <td className="px-2.5 py-1.5 text-right tnum">{Math.round(p.p * 100)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
