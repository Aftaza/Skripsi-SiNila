"use client";

import {
  Droplets,
  Thermometer,
  Wind,
  Eye,
  Waves,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui";
import { SENSOR_PARAMS } from "@/lib/constants";
import { formatSensorValue } from "@/lib/format";
import { cn, getStatusColor } from "@/lib/utils";
import type { WaterQualityReading } from "@/types/sensor";

const PARAM_ICONS: Record<string, React.ElementType> = {
  ph: Droplets,
  temperature: Thermometer,
  ammonia: Wind,
  turbidity: Eye,
  waterLevel: Waves,
};

const STATUS_STYLES = {
  safe: {
    bg: "bg-emerald-50 dark:bg-emerald-900/20",
    text: "text-emerald-700 dark:text-emerald-400",
    icon: "text-emerald-500",
  },
  warning: {
    bg: "bg-amber-50 dark:bg-amber-900/20",
    text: "text-amber-700 dark:text-amber-400",
    icon: "text-amber-500",
  },
  critical: {
    bg: "bg-red-50 dark:bg-red-900/20",
    text: "text-red-700 dark:text-red-400",
    icon: "text-red-500",
  },
};

/** Maps SENSOR_PARAMS display keys to actual WaterQualityReading field names. */
const FIELD_MAP: Record<string, keyof WaterQualityReading> = {
  ph: "phValue",
  temperature: "temperatureValue",
  ammonia: "ammoniaPpm",
  turbidity: "turbidityAdc",
  waterLevel: "waterLevel",
};

interface SensorSummaryCardProps {
  data: WaterQualityReading | null;
}

export function SensorSummaryCard({ data }: SensorSummaryCardProps) {
  // Turbidity dihapus: sensornya dicabut (Phase 1) dan firmware kirim sentinel 0 —
  // bila ditampilkan apa adanya akan tampak hijau "aman" seolah masih terpantau.
  const params = ["ph", "temperature", "ammonia", "waterLevel"] as const;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Kualitas Air</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {params.map((key) => {
            const config = SENSOR_PARAMS[key];
            const Icon = PARAM_ICONS[key];
            const field = FIELD_MAP[key];
            const value = data && field ? data[field] as number : null;
            const status = value !== null
              ? getStatusColor(value, { safe: config.safe, warning: config.warning })
              : "safe";
            const styles = STATUS_STYLES[status];

            return (
              <div
                key={key}
                className={cn(
                  "flex flex-col items-center gap-2 rounded-xl p-4 transition-colors",
                  styles.bg
                )}
              >
                <Icon className={cn("h-5 w-5", styles.icon)} />
                <span className="text-[11px] text-text-muted dark:text-slate-400 uppercase tracking-wider font-medium">
                  {config.label}
                </span>
                <span className={cn("text-xl font-bold font-mono", styles.text)}>
                  {value !== null ? formatSensorValue(value, config.decimals) : "--"}
                </span>
                <span className="text-[10px] text-text-muted dark:text-slate-500">
                  {config.unit || "—"}
                </span>
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
