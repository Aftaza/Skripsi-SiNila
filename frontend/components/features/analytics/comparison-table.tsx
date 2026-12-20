// Tabel banding siklus baseline vs adaptif — dari /api/cycles/comparison.

import { Card, CardHeader, CardTitle, CardContent, Badge, Skeleton } from "@/components/ui";
import type { CycleComparison } from "@/types/fcr";

export function ComparisonTable({
  rows,
  loading,
  error,
}: {
  rows: CycleComparison[];
  loading: boolean;
  error: string | null;
}) {
  return (
    <Card>
      <CardHeader><CardTitle>Banding Siklus</CardTitle></CardHeader>
      <CardContent>
        {loading ? (
          <div className="space-y-3">
            {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-6 w-full" />)}
          </div>
        ) : error ? (
          <p className="text-red-500 text-sm">{error}</p>
        ) : rows.length === 0 ? (
          <p className="text-slate-400 text-sm">Belum ada siklus untuk dibandingkan.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-slate-500 border-b">
                  <th className="pb-2 pr-4">Siklus</th>
                  <th className="pb-2 pr-4">Mode</th>
                  <th className="pb-2 pr-4">Hari</th>
                  <th className="pb-2 pr-4">Pakan (kg)</th>
                  <th className="pb-2 pr-4">Gain (kg)</th>
                  <th className="pb-2 pr-4">FCR</th>
                  <th className="pb-2 pr-4">SGR</th>
                  <th className="pb-2 pr-4">Survival</th>
                  <th className="pb-2">Hemat</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.cycleId} className="border-b last:border-0 hover:bg-slate-50 dark:hover:bg-slate-700/50">
                    <td className="py-2 pr-4">{r.name}</td>
                    <td className="py-2 pr-4">
                      <Badge variant={r.mode === "adaptive" ? "primary" : "default"}>
                        {r.mode === "adaptive" ? "Adaptif" : "Baseline"}
                      </Badge>
                    </td>
                    <td className="py-2 pr-4 font-mono text-xs">{r.days}</td>
                    <td className="py-2 pr-4 font-mono text-xs">{(r.feedGrams / 1000).toFixed(2)}</td>
                    <td className="py-2 pr-4 font-mono text-xs">{(r.gainG / 1000).toFixed(2)}</td>
                    <td className="py-2 pr-4 font-mono text-xs">{r.fcr != null ? r.fcr.toFixed(2) : "—"}</td>
                    <td className="py-2 pr-4 font-mono text-xs">{r.sgrPercentPerDay != null ? `${r.sgrPercentPerDay.toFixed(2)}%` : "—"}</td>
                    <td className="py-2 pr-4 font-mono text-xs">{r.survivalPercent.toFixed(1)}%</td>
                    <td className="py-2 font-mono text-xs">
                      {r.savingsPercent != null ? (
                        <span className={r.savingsPercent >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-500"}>
                          {r.savingsPercent >= 0 ? "-" : "+"}{Math.abs(r.savingsPercent).toFixed(1)}%
                        </span>
                      ) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
