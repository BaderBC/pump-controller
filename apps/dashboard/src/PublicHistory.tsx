import { type Sample, staleMs } from "@boiler/protocol";
import { activity, clock, date, duration } from "./data";
import { Clock3, Power, Activity } from "lucide-react";
import { useState } from "react";

export function PublicHistory({
  samples,
  now,
}: {
  samples: Sample[];
  now: number;
}) {
  const [selected, select] = useState<number | null>(null);
  const start = Math.min(now - 15 * 60000, samples[0]?.at || now);
  const n = Math.min(48, Math.max(1, Math.floor((now - start) / 60000)));
  const buckets = Array.from({ length: n }, (_, i) => {
    const t = start + ((now - start) * i) / n;
    const readings = samples.filter(
      (s) => s.at >= t && (i === n - 1 || s.at < t + (now - start) / n),
    );
    const recent = samples.findLast((s) => s.at < t);
    const held = recent && t - recent.at <= staleMs;
    return {
      t,
      count: readings.length,
      known: readings.length > 0 || held,
      on: readings.length
        ? readings.some((s) => s.state.pump)
        : held && recent.state.pump,
    };
  });
  const st = activity(samples);
  return (
    <section className="panel box reports">
      <div className="boxhead">
        <h2>Historia pracy</h2>
        <span className="tag">
          {samples.length}{" "}
          {samples.length === 1
            ? "odczyt"
            : samples.length % 10 >= 2 &&
                samples.length % 10 <= 4 &&
                !(samples.length % 100 >= 12 && samples.length % 100 <= 14)
              ? "odczyty"
              : "odczytów"}
        </span>
      </div>
      <div className="legend">
        <span>
          <i className="pow" />
          P1 włączone
        </span>
        <span>
          <i className="boiler" />
          P1 wyłączone
        </span>
        <span>
          <i className="missing" />
          Brak danych
        </span>
      </div>
      <div
        className="timeline"
        onPointerLeave={() => select(null)}
        onPointerMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          select(
            Math.min(
              n - 1,
              Math.max(0, Math.floor(((e.clientX - box.left) * n) / box.width)),
            ),
          );
        }}
      >
        {buckets.map(({ t, count, on, known }, i) => (
          <i
            key={i}
            style={{ opacity: selected != null && i !== selected ? 0.55 : 1 }}
            className={known ? (on ? "pow" : "boiler") : "missing"}
            title={clock(t) + " · " + count}
          />
        ))}
        {selected != null && (
          <div
            className="tip"
            style={{ left: "min(100% - 160px," + (selected / n) * 100 + "%)" }}
          >
            {date(buckets[selected].t)} · {clock(buckets[selected].t)}
            <br />
            Liczba próbek: {buckets[selected].count}
          </div>
        )}
      </div>
      <div className="times">
        {[0, 0.25, 0.5, 0.75, 1].map((f) => (
          <span key={f}>{clock(start + f * (now - start))}</span>
        ))}
      </div>
      <div className="rowstats">
        <span>
          <Clock3 />
          Czas pracy <b>{st.known ? duration(st.duration / 1000) : "—"}</b>
        </span>
        <span>
          <Power />
          Uruchomienia <b>{st.known ? st.starts : "—"}</b>
        </span>
        <span>
          <Activity />
          Aktywność{" "}
          <b>
            {st.known ? Math.round((st.duration / st.known) * 100) + "%" : "—"}
          </b>
        </span>
      </div>
    </section>
  );
}
