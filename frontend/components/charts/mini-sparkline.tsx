"use client";

import {
  LineChart,
  Line,
  ResponsiveContainer,
} from "recharts";

interface MiniSparklineProps {
  data: number[];
  color?: string;
  height?: number;
  width?: number;
}

export function MiniSparkline({
  data,
  color = "#3B82F6",
  height = 32,
  width = 80,
}: MiniSparklineProps) {
  const chartData = data.map((value, i) => ({ index: i, value }));

  return (
    <ResponsiveContainer width={width} height={height}>
      <LineChart data={chartData}>
        <Line
          type="monotone"
          dataKey="value"
          stroke={color}
          strokeWidth={1.5}
          dot={false}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}
