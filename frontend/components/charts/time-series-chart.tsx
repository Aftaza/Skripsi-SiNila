"use client";

import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import { cn } from "@/lib/utils";
import type { TimeRangeValue } from "@/lib/constants";
import { TIME_RANGES } from "@/lib/constants";

interface DataPoint {
  timestamp: string;
  [key: string]: string | number;
}

interface LineConfig {
  dataKey: string;
  label: string;
  color: string;
}

interface TimeSeriesChartProps {
  data: DataPoint[];
  lines: LineConfig[];
  timeRange: TimeRangeValue;
  onTimeRangeChange: (value: TimeRangeValue) => void;
  height?: number;
  className?: string;
}

export function TimeSeriesChart({
  data,
  lines,
  timeRange,
  onTimeRangeChange,
  height = 300,
  className,
}: TimeSeriesChartProps) {
  return (
    <div className={cn("w-full", className)}>
      {/* Time Range Selector */}
      <div className="flex items-center gap-1 mb-4">
        {TIME_RANGES.map((range) => (
          <button
            key={range.value}
            onClick={() => onTimeRangeChange(range.value)}
            className={cn(
              "px-3 py-1.5 text-xs font-medium rounded-lg transition-colors",
              timeRange === range.value
                ? "bg-primary-600 text-white"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-700 dark:text-slate-300 dark:hover:bg-slate-600"
            )}
          >
            {range.label}
          </button>
        ))}
      </div>

      {/* Chart */}
      <ResponsiveContainer width="100%" height={height}>
        <LineChart data={data} margin={{ top: 5, right: 10, left: 0, bottom: 5 }}>
          <CartesianGrid
            strokeDasharray="3 3"
            stroke="currentColor"
            className="text-slate-200 dark:text-slate-700"
          />
          <XAxis
            dataKey="timestamp"
            tick={{ fontSize: 11 }}
            stroke="currentColor"
            className="text-text-muted"
          />
          <YAxis
            tick={{ fontSize: 11 }}
            stroke="currentColor"
            className="text-text-muted"
          />
          <Tooltip
            contentStyle={{
              backgroundColor: "var(--color-surface, #fff)",
              border: "1px solid var(--color-border, #e2e8f0)",
              borderRadius: "8px",
              fontSize: "12px",
            }}
          />
          <Legend
            wrapperStyle={{ fontSize: "12px", paddingTop: "8px" }}
          />
          {lines.map((line) => (
            <Line
              key={line.dataKey}
              type="monotone"
              dataKey={line.dataKey}
              name={line.label}
              stroke={line.color}
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 4, fill: line.color }}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
