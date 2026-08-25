interface SparklineProps {
  values: number[];
  color: string;
  /** Rendered flat when there is nothing to draw yet. */
  label?: string;
}

/**
 * A hairline trace of the last hour. Deliberately axis-less and unlabelled —
 * the exact numbers live in the card above it and in the chart below.
 */
export function Sparkline({ values, color, label }: SparklineProps) {
  const width = 100;
  const height = 28;

  if (values.length < 2) {
    return (
      <svg viewBox={`0 0 ${width} ${height}`} className="h-7 w-full" aria-hidden="true">
        <line
          x1="0"
          y1={height - 1}
          x2={width}
          y2={height - 1}
          stroke="var(--grid)"
          strokeWidth="1"
        />
      </svg>
    );
  }

  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const step = width / (values.length - 1);
  const y = (v: number) => height - 2 - ((v - min) / span) * (height - 4);

  const line = values.map((v, i) => `${i === 0 ? "M" : "L"}${(i * step).toFixed(2)},${y(v).toFixed(2)}`).join(" ");
  const area = `${line} L${width},${height} L0,${height} Z`;
  const lastY = y(values[values.length - 1]);

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className="h-7 w-full overflow-visible"
      role="img"
      aria-label={label}
    >
      <path d={area} fill={color} opacity="0.1" />
      <path
        d={line}
        fill="none"
        stroke={color}
        strokeWidth="1.5"
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
      <circle cx={width} cy={lastY} r="2" fill={color} stroke="var(--surface)" strokeWidth="2" />
    </svg>
  );
}
