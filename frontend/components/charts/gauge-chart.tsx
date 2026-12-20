"use client";

import { cn } from "@/lib/utils";

interface GaugeChartProps {
  value: number;
  min: number;
  max: number;
  label: string;
  unit: string;
  safeRange: [number, number];
  warningRange: [number, number];
  size?: number;
  className?: string;
}

export function GaugeChart({
  value,
  min,
  max,
  label,
  unit,
  safeRange,
  warningRange,
  size = 140,
  className,
}: GaugeChartProps) {
  const range = max - min;
  const pct = Math.max(0, Math.min(1, (value - min) / range));
  const angle = pct * 180;

  let status: "safe" | "warning" | "critical" = "critical";
  if (value >= safeRange[0] && value <= safeRange[1]) status = "safe";
  else if (value >= warningRange[0] && value <= warningRange[1]) status = "warning";

  const strokeColor = {
    safe: "#10B981",
    warning: "#F59E0B",
    critical: "#EF4444",
  }[status];

  const glowColor = {
    safe: "rgba(16,185,129,0.35)",
    warning: "rgba(245,158,11,0.35)",
    critical: "rgba(239,68,68,0.35)",
  }[status];

  const r = (size - 20) / 2;
  const cx = size / 2;
  const cy = size / 2 + 8;
  const svgH = cy + 28;

  // SVG Y-axis is flipped relative to math convention (Y increases downward).
  // Use -sin for Y so that angle π/2 (top in math) maps to cy - r (top in SVG).
  const px = (a: number) => cx + r * Math.cos(a);
  const py = (a: number) => cy - r * Math.sin(a);

  const startA = Math.PI;
  const fullEndA = 0;
  const valueEndA = Math.PI - (angle * Math.PI / 180);

  // Full 180° background track: left → clockwise through top → right
  const bgPath = `M ${px(startA)} ${py(startA)} A ${r} ${r} 0 1 1 ${px(fullEndA)} ${py(fullEndA)}`;

  // Partial value arc: left → clockwise through top → endpoint (sweep=1, small arc since angle≤180)
  const valPath =
    angle > 0
      ? `M ${px(startA)} ${py(startA)} A ${r} ${r} 0 0 1 ${px(valueEndA)} ${py(valueEndA)}`
      : null;

  return (
    <div className={cn("flex flex-col items-center", className)}>
      <svg width={size} height={svgH} viewBox={`0 0 ${size} ${svgH}`}>
        <path
          d={bgPath}
          fill="none"
          stroke="currentColor"
          strokeWidth="10"
          strokeLinecap="round"
          className="text-slate-200 dark:text-slate-600"
        />
        {valPath && (
          <path
            d={valPath}
            fill="none"
            stroke={strokeColor}
            strokeWidth="10"
            strokeLinecap="round"
            style={{
              filter: `drop-shadow(0 0 4px ${glowColor})`,
              transition: "all 0.5s ease-out",
            }}
          />
        )}
        <text
          x={cx}
          y={cy + 4}
          textAnchor="middle"
          fontSize="22"
          fontWeight="700"
          className="fill-slate-900 dark:fill-white font-mono"
        >
          {value.toFixed(1)}
        </text>
        <text
          x={cx}
          y={cy + 20}
          textAnchor="middle"
          fontSize="11"
          className="fill-slate-500 dark:fill-slate-400"
        >
          {unit || "—"}
        </text>
      </svg>
      <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 mt-0.5 text-center">
        {label}
      </span>
    </div>
  );
}
