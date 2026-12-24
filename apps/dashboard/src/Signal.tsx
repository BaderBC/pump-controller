import { type Sample, staleMs } from "@boiler/protocol";
import { clock, duration } from "./data";
import { Clock3, MemoryStick, Globe } from "lucide-react";
import { useEffect, useRef, useState } from "react";

export function Signal({
  samples,
  last,
  now,
}: {
  samples: Sample[];
  last: Sample;
  now: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, size] = useState(640);
  const [focus, show] = useState<Sample | null>(null);
  useEffect(() => {
    const obs = new ResizeObserver(([e]) => size(e.contentRect.width));
    obs.observe(ref.current!);
    return () => obs.disconnect();
  }, []);
  const points = samples.filter((s) => s.rssi != null && s.at > now - 3600000);
  const start = Math.min(now - 300000, points[0]?.at || now - 300000);
  const w = width - 55;
  const x = (t: number) => 38 + (w * (t - start)) / (now - start);
  const y = (s: Sample) =>
    12 + Math.max(0, Math.min(1, (-(s.rssi ?? -90) - 30) / 60)) * 120;
  const segments: string[] = [];
  let prev = 0;
  for (const s of points) {
    const xy = x(s.at).toFixed(1) + " " + y(s);
    if (s.at - prev > staleMs) segments.push("M" + xy + "h0");
    else segments[segments.length - 1] += "L" + xy;
    prev = s.at;
  }
  const current = focus ?? last;
  return (
    <section className="panel box signal">
      <div className="boxhead">
        <h2>Sygnał Wi-Fi</h2>
        <b>{current.rssi ?? "—"} dBm</b>
      </div>
      <div
        ref={ref}
        className="plot"
        onPointerLeave={() => show(null)}
        onPointerMove={(e) => {
          const pos = e.clientX - e.currentTarget.getBoundingClientRect().left;
          show(
            points.reduce<Sample | null>(
              (a, s) =>
                !a || Math.abs(x(s.at) - pos) < Math.abs(x(a.at) - pos) ? s : a,
              null,
            ),
          );
        }}
      >
        <svg
          width={width}
          height={168}
          role="img"
          aria-label="Historia sygnału Wi-Fi"
        >
          <defs>
            <linearGradient id="sig" x2="0" y2="1">
              <stop stopColor="var(--blue)" stopOpacity=".18" />
              <stop offset="1" stopColor="var(--blue)" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[30, 50, 70, 90].map((n, i) => (
            <g key={n}>
              <text x="0" y={16 + 40 * i}>
                −{n}
              </text>
              <line
                x1="38"
                x2={width - 17}
                y1={12 + 40 * i}
                y2={12 + 40 * i}
                stroke="var(--line)"
                strokeDasharray="4 4"
              />
            </g>
          ))}
          {segments.map((d, i) => (
            <g key={i}>
              <path
                d={
                  d +
                  "L" +
                  d.split("L").at(-1)!.replace("M", "").split(" ")[0] +
                  " 132H" +
                  d.slice(1).split(" ")[0] +
                  "Z"
                }
                fill="url(#sig)"
              />
              <path
                d={d}
                stroke="var(--blue)"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              />
            </g>
          ))}
          {points.map((s) => (
            <circle
              key={s.at}
              cx={x(s.at)}
              cy={y(s)}
              r={s === focus ? 5 : 3}
              fill="var(--blue)"
            />
          ))}
          {[0, 0.25, 0.5, 0.75, 1].map((f) => (
            <text
              key={f}
              x={38 + w * f}
              textAnchor={f === 0 ? "start" : f === 1 ? "end" : "middle"}
              y="158"
            >
              {clock(start + (now - start) * f)}
            </text>
          ))}
        </svg>
      </div>
      <div className="rowstats">
        <span>
          <Globe />
          Adres IP <b>{last.ip}</b>
        </span>
        <span>
          <Clock3 />
          Czas pracy <b>{duration(last.uptime_s)}</b>
        </span>
        <span>
          <MemoryStick />
          Wolne RAM{" "}
          <b>{last.heap ? Math.round(last.heap / 1024) + " KiB" : "—"}</b>
        </span>
      </div>
    </section>
  );
}
