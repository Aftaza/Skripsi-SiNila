"use client";

import { useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle, Badge } from "@/components/ui";
import { GaugeChart } from "@/components/charts/gauge-chart";
import { TimeSeriesChart } from "@/components/charts/time-series-chart";
import { useSensorStore } from "@/stores/sensor-store";
import { useTimeRange } from "@/hooks/use-time-range";
import { SENSOR_PARAMS } from "@/lib/constants";
import { formatTime } from "@/lib/format";
import { STATUS_KOLAM_MAP, FALLBACK_STATUS, BoxTemperatureGauge } from "./shared";

// ─── RINGKASAN TAB (Phase 8 — D1: murni monitoring, semua kontrol pindah ke KontrolTab) ──

export function RingkasanTab() {
  const waterQuality = useSensorStore((s) => s.waterQuality);
  const history = useSensorStore((s) => s.waterQualityHistory);
  const { value: timeRange, setValue: setTimeRange } = useTimeRange("24h");

  // Phase 1 sidestream sampling fields — pH freshness display
  const phAgeSec  = waterQuality?.phAgeSec  ?? null;
  const phSettled = waterQuality?.phSettled ?? null;

  // Build chart data — turbidity removed (OFFLINE), kept for historical rows
  const chartData = useMemo(
    () =>
      history.map((r) => ({
        timestamp: formatTime(r.recordedAt),
        ...(r.phValue          != null && { pH:   r.phValue }),
        ...(r.temperatureValue != null && { Temp: r.temperatureValue }),
        ...(r.ammoniaPpm       != null && { NH3:  r.ammoniaPpm }),
      })),
    [history]
  );

  const chartLines = [
    { dataKey: "pH",   label: "pH",          color: "#3B82F6" },
    { dataKey: "Temp", label: "Suhu (°C)",    color: "#F59E0B" },
    { dataKey: "NH3",  label: "Amonia (ppm)", color: "#EF4444" },
  ];

  // Turbidity removed from gauges (sensor OFFLINE; replaced by WaterClarityWidget)
  const gaugeItems: Array<{ paramKey: string; value: number }> = [
    { paramKey: "ph",          value: waterQuality?.phValue         ?? SENSOR_PARAMS.ph.safe[0] },
    { paramKey: "temperature", value: waterQuality?.temperatureValue ?? SENSOR_PARAMS.temperature.safe[0] },
    { paramKey: "ammonia",     value: waterQuality?.ammoniaPpm       ?? SENSOR_PARAMS.ammonia.safe[0] },
    { paramKey: "waterLevel",  value: waterQuality?.waterLevel       ?? SENSOR_PARAMS.waterLevel.safe[0] },
  ];

  return (
    <>
      {/* Status Inferensi */}
      {waterQuality && (
        <div className="flex flex-col gap-1 mb-4">
          <div className="flex items-center gap-2">
            <span className="text-sm text-slate-500">Status Inferensi:</span>
            <Badge className={(STATUS_KOLAM_MAP[waterQuality.statusKolam] ?? FALLBACK_STATUS).className}>
              {(STATUS_KOLAM_MAP[waterQuality.statusKolam] ?? FALLBACK_STATUS).label}
            </Badge>
            <Badge className="text-xs bg-slate-100 text-slate-500">Data Collection</Badge>
          </div>
          {/* pH freshness — shows age + settle status of the last sidestream sample */}
          {phAgeSec != null && (
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>pH terakhir diukur:</span>
              <span className={phAgeSec > 600 ? 'text-amber-600 font-medium' : 'text-green-600'}>
                {phAgeSec < 60 ? 'baru saja' : `${Math.round(phAgeSec / 60)}m lalu`}
              </span>
              {phSettled === true  && <span className="text-green-600">• settle ✓</span>}
              {phSettled === false && <span className="text-amber-600">• timeout</span>}
            </div>
          )}
        </div>
      )}

      {/* Additional metric card: Box Temp */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
        <BoxTemperatureGauge value={waterQuality?.boxTemperature ?? null} />
      </div>

      {/* Live Gauges */}
      <Card className="mb-6">
        <CardHeader>
          <CardTitle>Parameter Langsung</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-6 justify-items-center">
            {gaugeItems.map(({ paramKey, value }) => {
              const config = SENSOR_PARAMS[paramKey];
              return (
                <GaugeChart
                  key={paramKey}
                  value={value}
                  min={config.min}
                  max={config.max}
                  label={config.label}
                  unit={config.unit}
                  safeRange={config.safe}
                  warningRange={config.warning}
                />
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* Historical Chart */}
      <Card className="mb-6">
        <CardHeader>
          <CardTitle>Tren Historis</CardTitle>
        </CardHeader>
        <CardContent>
          <TimeSeriesChart
            data={chartData}
            lines={chartLines}
            timeRange={timeRange}
            onTimeRangeChange={setTimeRange}
            height={350}
          />
        </CardContent>
      </Card>
    </>
  );
}
