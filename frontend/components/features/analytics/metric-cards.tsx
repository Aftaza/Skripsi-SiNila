// Kartu KPI ringkas untuk siklus aktif: FCR, total pakan, biomassa, SGR, survival.
// fcr === null selalu tampil "—", tidak pernah 0/NaN/Infinity (aturan non-fungsional brief).

import { Card } from "@/components/ui";
import type { FcrMetrics } from "@/types/fcr";
import { cn } from "@/lib/utils";

function MetricCard({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "good" | "bad" | "neutral" }) {
  return (
    <Card className="p-4">
      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</p>
      <p className={cn(
        "text-2xl font-bold font-mono mt-1",
        tone === "good" && "text-emerald-600 dark:text-emerald-400",
        tone === "bad" && "text-red-500",
        (!tone || tone === "neutral") && "text-text-primary dark:text-slate-100",
      )}>
        {value}
      </p>
      {sub && <p className="text-xs text-slate-400 mt-1">{sub}</p>}
    </Card>
  );
}

export function MetricCards({ metrics }: { metrics: FcrMetrics }) {
  const fcrTone: "good" | "bad" | "neutral" =
    metrics.fcr == null ? "neutral" : metrics.fcr <= metrics.targetFcr ? "good" : "bad";

  return (
    <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
      <MetricCard
        label="FCR Berjalan"
        value={metrics.fcr != null ? metrics.fcr.toFixed(2) : "—"}
        sub={`Target ${metrics.targetFcr.toFixed(2)}`}
        tone={fcrTone}
      />
      <MetricCard
        label="Total Pakan"
        value={`${(metrics.feedGrams / 1000).toFixed(2)} kg`}
        sub={metrics.feedRowsMissingGrams > 0 ? `${metrics.feedRowsMissingGrams} dosis tanpa data gram` : undefined}
      />
      <MetricCard
        label="Biomassa Saat Ini"
        value={`${(metrics.currentBiomassG / 1000).toFixed(2)} kg`}
        sub={`Awal ${(metrics.initialBiomassG / 1000).toFixed(2)} kg`}
      />
      <MetricCard
        label="SGR"
        value={metrics.sgrPercentPerDay != null ? `${metrics.sgrPercentPerDay.toFixed(2)}%/hari` : "—"}
      />
      <MetricCard
        label="Survival"
        value={`${metrics.survivalPercent.toFixed(1)}%`}
        sub={`${metrics.aliveCount}/${metrics.seedCount} ekor`}
        tone={metrics.survivalPercent >= 80 ? "good" : metrics.survivalPercent < 60 ? "bad" : "neutral"}
      />
    </div>
  );
}
