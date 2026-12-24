import { useEffect, useRef, useState } from "react";
import { intervals, hasGap, type Sample } from "@boiler/protocol";
import { activity, clock, date, degrees, duration, ranges } from "./data";
import {
  ChartNoAxesCombined,
  Download,
  Maximize2,
  Minimize2,
  Power,
  Timer,
  Activity,
} from "lucide-react";

const series = ["furnace", "boiler"] as const;
const labels = ["Piec", "Bojler"];
export function Spark({ values, color }: { values: number[]; color: string }) {
  const max = Math.max(...values),
    min = Math.min(...values);
  if (values.length < 2) return null;
  const d = values
    .map(
      (n, i) =>
        (i ? "L" : "M") +
        ((i * 126) / (values.length - 1)).toFixed(1) +
        " " +
        (34 - (29 * (n - min)) / (max - min || 1)).toFixed(1),
    )
    .join("");
  return (
    <svg
      className="spark"
      viewBox="0 0 128 44"
      preserveAspectRatio="none"
      aria-hidden
    >
      <defs>
        <linearGradient id={"fade" + color} x2="0" y2="1">
          <stop stopColor={"var(--" + color + ")"} stopOpacity=".22" />
          <stop offset="1" stopColor={"var(--" + color + ")"} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={d + "V44H0Z"} fill={"url(#fade" + color + ")"} />
      <path
        d={d}
        fill="none"
        stroke={"var(--" + color + ")"}
        strokeLinejoin="round"
        strokeWidth="2"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

export function Chart({
  samples,
  hours,
  change,
  isDemo,
  now,
}: {
  samples: Sample[];
  hours: number;
  change: (n: number) => void;
  isDemo: boolean;
  now: number;
}) {
  const [hover, setHover] = useState<number | null>(null),
    [big, expand] = useState(false),
    [hidden, hide] = useState(-1);
  const [width, resize] = useState(920);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const obs = new ResizeObserver(([e]) =>
      resize(Math.max(200, Math.round(e.contentRect.width))),
    );
    obs.observe(ref.current!);
    return () => obs.disconnect();
  }, []);
  useEffect(() => {
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape") expand(false);
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, []);
  const start = now - hours * 3600000;
  const raw = samples
    .flatMap((s) => [s.state.furnace, s.state.boiler])
    .filter((n) => n != null)
    .map((n) => n / 16);
  const min = raw.length ? raw.reduce((a, b) => Math.min(a, b)) : 0,
    max = raw.length ? raw.reduce((a, b) => Math.max(a, b)) : 1;
  const step = Math.max(1, Math.ceil((max - min + 2) / 5 / 5)) * 5;
  const low = Math.floor((min - 1) / 5) * 5,
    high = low + step * Math.max(4, Math.ceil((max + 1 - low) / step));
  const wide = width > 650,
    rows = Math.round((high - low) / step),
    left = wide ? 49 : 38,
    right = wide ? 20 : 8,
    w = width - left - right,
    h = big ? Math.max(225, innerHeight - 370) : wide ? 204 : 149;
  const x = (t: number) =>
    left + Math.max(0, Math.min(w, (w * (t - start)) / (now - start)));
  const y = (v: number) => 12 + h - (h * (v / 16 - low)) / (high - low);
  const paths = series.map((k) => {
    const segments: string[] = [];
    let prev: Sample | undefined;
    for (const s of samples) {
      const n = s.state[k];
      if (n == null) {
        prev = undefined;
        continue;
      }
      const next = x(s.at).toFixed(1) + " " + y(n).toFixed(1);
      if (!prev || (!isDemo && hasGap(prev, s)))
        segments.push("M" + next + "h0");
      else segments[segments.length - 1] += "L" + next;
      prev = s;
    }
    return segments;
  });
  const stat = activity(samples, isDemo);
  const nearest =
    hover === null
      ? null
      : samples.reduce<Sample | null>(
          (best, s) =>
            !best || Math.abs(x(s.at) - hover) < Math.abs(x(best.at) - hover)
              ? s
              : best,
          null,
        );
  const pointer = nearest ? x(nearest.at) : 0;
  function download() {
    const url = URL.createObjectURL(
      new Blob(
        [
          "\uFEFFczas;piec_C;bojler_C;P1\n" +
            samples
              .map((s) =>
                [
                  new Date(s.at).toISOString(),
                  s.state.furnace == null ? "" : degrees(s.state.furnace),
                  s.state.boiler == null ? "" : degrees(s.state.boiler),
                  Number(s.state.pump),
                ].join(";"),
              )
              .join("\n"),
        ],
        { type: "text/csv" },
      ),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "boiler-" + (isDemo ? "demo-" : "") + hours + "h.csv";
    a.click();
    URL.revokeObjectURL(url);
  }
  return (
    <section className={"panel chart " + (big ? "zoom" : "")}>
      <div className="charthead">
        <h2>Historia temperatur</h2>
        <div className="actions">
          <div className="tabs">
            {intervals.map((t, i) => (
              <button
                key={t}
                aria-pressed={hours === t}
                onClick={() => {
                  change(t);
                  setHover(null);
                }}
              >
                {ranges[i]}
              </button>
            ))}
          </div>
          <button
            className="icon"
            title="Pobierz CSV"
            onClick={download}
            disabled={!samples.length}
          >
            <Download />
          </button>
          <button
            className="icon"
            title={big ? "Zamknij" : "Powiększ"}
            onClick={() => expand(!big)}
          >
            {big ? <Minimize2 /> : <Maximize2 />}
          </button>
        </div>
      </div>
      <div className="legend">
        {series.map((key, i) => (
          <button
            key={key}
            className={hidden === i ? "dim" : ""}
            onClick={() => hide(hidden === i ? -1 : i)}
          >
            <i className={key} />
            {labels[i]}
          </button>
        ))}
        <span>
          <i className="pow" />
          Praca pompy
        </span>
      </div>
      <div
        ref={ref}
        className="plot"
        onPointerLeave={() => setHover(null)}
        onPointerCancel={() => setHover(null)}
        onPointerMove={(e) =>
          setHover(e.clientX - e.currentTarget.getBoundingClientRect().left)
        }
        onPointerDown={(e) =>
          setHover(e.clientX - e.currentTarget.getBoundingClientRect().left)
        }
      >
        {raw.length === 0 ? (
          <div className="empty" style={{ height: h + 78 }}>
            <ChartNoAxesCombined size={30} />
            Brak pomiarów temperatury w tym okresie
          </div>
        ) : (
          <>
            <svg
              width={width}
              height={h + 78}
              role="img"
              aria-label="Temperatura i okresy pracy pompy"
            >
              {Array.from({ length: rows + 1 }, (_, i) => (
                <g key={i}>
                  <line
                    x1={left}
                    x2={width - right}
                    y1={12 + (h * i) / rows}
                    y2={12 + (h * i) / rows}
                    stroke="var(--line)"
                    strokeDasharray="4 4"
                  />
                  <text x={left - 11} y={16 + (h * i) / rows} textAnchor="end">
                    {+(high - ((high - low) * i) / rows).toFixed(1)}°
                  </text>
                </g>
              ))}
              {paths.map(
                (segments, i) =>
                  hidden !== i && (
                    <g key={i}>
                      <defs>
                        <linearGradient
                          id={"area" + i}
                          x1="0"
                          x2="0"
                          y1="0"
                          y2="1"
                        >
                          <stop
                            offset="0"
                            stopColor={i ? "var(--blue)" : "var(--orange)"}
                            stopOpacity=".13"
                          />
                          <stop
                            offset="1"
                            stopColor={i ? "var(--blue)" : "var(--orange)"}
                            stopOpacity="0"
                          />
                        </linearGradient>
                      </defs>
                      {segments.map((d, j) => {
                        const end = d
                          .split("L")
                          .at(-1)!
                          .replace("M", "")
                          .split(" ")[0];
                        return (
                          <g key={j}>
                            <path
                              d={
                                d +
                                "L" +
                                end +
                                " " +
                                (h + 12) +
                                "H" +
                                d.slice(1).split(" ")[0] +
                                "Z"
                              }
                              fill={"url(#area" + i + ")"}
                            />
                            <path
                              d={d}
                              fill="none"
                              stroke={i ? "var(--blue)" : "var(--orange)"}
                              strokeWidth={wide ? 2.45 : 1.9}
                              strokeLinejoin="round"
                              strokeLinecap="round"
                            />
                          </g>
                        );
                      })}
                    </g>
                  ),
              )}
              <rect
                x={left}
                y={h + 31}
                width={w}
                height={8}
                rx={3}
                fill="var(--soft)"
              />
              {stat.runs.map((r) => (
                <rect
                  key={r.start}
                  x={x(r.start)}
                  y={h + 31}
                  width={Math.max(1, x(r.end) - x(r.start))}
                  height={8}
                  rx="3"
                  fill="var(--green)"
                  opacity=".84"
                />
              ))}
              {Array.from({ length: (wide ? 6 : 3) + 1 }, (_, i) => {
                const f = i / (wide ? 6 : 3),
                  t = start + (now - start) * f;
                return (
                  <text
                    key={i}
                    x={x(t)}
                    y={h + 65}
                    textAnchor={f === 0 ? "start" : f === 1 ? "end" : "middle"}
                  >
                    {hours > 24 ? date(t) : clock(t)}
                  </text>
                );
              })}
              {nearest && (
                <line
                  x1={pointer}
                  x2={pointer}
                  y1={0}
                  y2={h + 40}
                  stroke="var(--muted)"
                  strokeDasharray="4 3"
                />
              )}
              {series.map((k, i) => {
                const s = nearest || samples.at(-1),
                  v = s?.state[k];
                return (
                  v != null &&
                  i !== hidden && (
                    <circle
                      key={k}
                      cx={x(s!.at)}
                      cy={y(v)}
                      r={4.5}
                      fill={i ? "var(--blue)" : "var(--orange)"}
                      stroke="var(--card)"
                      strokeWidth="2"
                    />
                  )
                );
              })}
            </svg>
            {nearest && (
              <div
                className="tip"
                style={{
                  left: Math.max(
                    0,
                    Math.min(
                      width - 166,
                      pointer + (pointer > width - 185 ? -173 : 13),
                    ),
                  ),
                }}
              >
                <b>
                  {date(nearest.at)} · {clock(nearest.at, true)}
                </b>
                {series.map((k, i) => (
                  <div key={k}>
                    {labels[i]}
                    <strong>{degrees(nearest.state[k])} °C</strong>
                  </div>
                ))}
                <div>
                  Pompa<strong>{nearest.state.pump ? "Wł." : "Wył."}</strong>
                </div>
              </div>
            )}
          </>
        )}
      </div>
      <div className="rowstats">
        <span>
          <Timer />
          Czas pracy <b>{stat.known ? duration(stat.duration / 1000) : "—"}</b>
        </span>
        <span>
          <Power />
          Uruchomienia <b>{stat.known ? stat.starts : "—"}</b>
        </span>
        <span>
          <Activity />
          Aktywność{" "}
          <b>
            {stat.known
              ? Math.round((stat.duration / stat.known) * 100) + "%"
              : "—"}
          </b>
        </span>
      </div>
    </section>
  );
}
