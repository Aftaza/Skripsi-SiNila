"use client";

import { useState, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle, Button } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import { api } from "@/lib/api";
import { ChevronLeft, ChevronRight, Droplet } from "lucide-react";
import type { WaterClarityReading } from "@/types/sensor";

// ─── CLARITY LOG TABLE (Phase 6) ────────────────────────────────────────────

const CLARITY_LOG_LIMIT = 10;

export function ClarityLogTable() {
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<WaterClarityReading[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api.waterClarity.getHistory({ nodeId: "node3", page, limit: CLARITY_LOG_LIMIT })
      .then((res) => {
        if (cancelled) return;
        setRows(res.data);
        setTotal(res.meta?.total ?? res.data.length);
      })
      .catch(() => { if (!cancelled) setError("Gagal memuat log kejernihan."); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [page]);

  const totalPages = Math.max(1, Math.ceil(total / CLARITY_LOG_LIMIT));

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Droplet className="h-4 w-4 text-cyan-500" />
          Log Inferensi Kejernihan
        </CardTitle>
      </CardHeader>
      <CardContent>
        {error ? (
          <p className="text-red-500 text-sm py-4">{error}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm whitespace-nowrap">
              <thead>
                <tr className="text-left text-slate-500 border-b">
                  <th className="pb-2 pr-4 font-medium">Waktu</th>
                  <th className="pb-2 pr-4 font-medium">Status</th>
                  <th className="pb-2 pr-4 font-medium">Clarity Index</th>
                  <th className="pb-2 pr-4 font-medium">Sumber</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  Array.from({ length: 5 }).map((_, i) => (
                    <tr key={i} className="border-b last:border-0">
                      <td colSpan={4} className="py-2.5">
                        <div className="h-4 w-full rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
                      </td>
                    </tr>
                  ))
                ) : rows.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-slate-400 text-sm">
                      Belum ada data kejernihan.
                    </td>
                  </tr>
                ) : (
                  rows.map((r) => (
                    <tr key={r.id} className="border-b last:border-0 hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-colors">
                      <td className="py-2.5 pr-4 font-mono text-xs">{formatDateTime(r.recordedAt)}</td>
                      <td className="py-2.5 pr-4">
                        <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                          r.status === "KERUH" ? "bg-amber-100 text-amber-700" : "bg-green-100 text-green-700"
                        }`}>
                          {r.status}
                        </span>
                      </td>
                      <td className="py-2.5 pr-4">{r.clarityIndex != null ? r.clarityIndex.toFixed(1) : "–"}</td>
                      <td className="py-2.5 pr-4 text-xs text-slate-500">
                        {r.snapshotFilename ? (
                          <a
                            href={`${(process.env.NEXT_PUBLIC_API_URL ?? "/api").replace("/api", "")}/uploads/snapshots/${r.snapshotFilename}`}
                            target="_blank"
                            rel="noreferrer"
                            className="underline hover:text-primary-500"
                          >
                            {r.metrics?.burst ? "Burst" : "Snapshot"} (foto)
                          </a>
                        ) : r.metrics?.burst ? "Burst" : "Snapshot"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex items-center justify-between mt-4">
          <span className="text-xs text-slate-400">
            Halaman {page} dari {totalPages}
          </span>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              <ChevronLeft className="h-4 w-4" />
              Sebelumnya
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Berikutnya
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
