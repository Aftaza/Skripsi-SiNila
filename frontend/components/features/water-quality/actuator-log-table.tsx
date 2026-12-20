"use client";

import { useState, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle, Button } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import { api } from "@/lib/api";
import { ChevronLeft, ChevronRight, ListChecks } from "lucide-react";
import type { ActuatorTransition } from "@/types/sensor";

// ─── ACTUATOR LOG TABLE (Phase 8) ────────────────────────────────────────────

const ACTUATOR_LOG_LIMIT = 10;

const ACTUATOR_LABELS: Record<ActuatorTransition["actuator"], string> = {
  valve_isi:   "Valve Isi",
  valve_kuras: "Valve Kuras",
  pump_fill:   "Pompa Isi (Sampling)",
  pump_drain:  "Pompa Kuras (Sampling)",
};

function describeChange(t: ActuatorTransition): string {
  const isPump = t.actuator.startsWith("pump_");
  const [off, on] = isPump ? ["MATI", "NYALA"] : ["TUTUP", "BUKA"];
  return t.toState ? `${off} → ${on}` : `${on} → ${off}`;
}

export function ActuatorLogTable() {
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<ActuatorTransition[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api.telemetry.getActuatorLog({ nodeId: "node1", page, limit: ACTUATOR_LOG_LIMIT })
      .then((res) => {
        if (cancelled) return;
        setRows(res.data);
        setTotal(res.meta?.total ?? res.data.length);
      })
      .catch(() => { if (!cancelled) setError("Gagal memuat log aktuator."); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [page]);

  const totalPages = Math.max(1, Math.ceil(total / ACTUATOR_LOG_LIMIT));

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ListChecks className="h-4 w-4 text-slate-500" />
          Log Aktivitas Aktuator
        </CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-xs text-slate-400 dark:text-slate-500 mb-3">
          Diturunkan dari riwayat telemetry (resolusi ~28.8 detik) — bukan log perintah. Mode adalah konteks AUTO/MANUAL saat itu, bukan siapa yang menekan tombol.
        </p>
        {error ? (
          <p className="text-red-500 text-sm py-4">{error}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm whitespace-nowrap">
              <thead>
                <tr className="text-left text-slate-500 border-b">
                  <th className="pb-2 pr-4 font-medium">Waktu</th>
                  <th className="pb-2 pr-4 font-medium">Aktuator</th>
                  <th className="pb-2 pr-4 font-medium">Perubahan</th>
                  <th className="pb-2 pr-4 font-medium">Mode</th>
                  <th className="pb-2 pr-4 font-medium">Level Air</th>
                  <th className="pb-2 pr-4 font-medium">Fase Siklus</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  Array.from({ length: 5 }).map((_, i) => (
                    <tr key={i} className="border-b last:border-0">
                      <td colSpan={6} className="py-2.5">
                        <div className="h-4 w-full rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
                      </td>
                    </tr>
                  ))
                ) : rows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-slate-400 text-sm">
                      Belum ada perubahan aktuator tercatat.
                    </td>
                  </tr>
                ) : (
                  rows.map((r, i) => (
                    <tr key={`${r.recordedAt}-${r.actuator}-${i}`} className="border-b last:border-0 hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-colors">
                      <td className="py-2.5 pr-4 font-mono text-xs">{formatDateTime(r.recordedAt)}</td>
                      <td className="py-2.5 pr-4">{ACTUATOR_LABELS[r.actuator]}</td>
                      <td className="py-2.5 pr-4">{describeChange(r)}</td>
                      <td className="py-2.5 pr-4">{r.waterMode ?? "–"}</td>
                      <td className="py-2.5 pr-4">{r.waterLevel != null ? r.waterLevel.toFixed(1) : "–"}</td>
                      <td className="py-2.5 pr-4">{r.drainSeq ?? "–"}</td>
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
