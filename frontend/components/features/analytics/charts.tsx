"use client";

// Grafik siklus FCR: biomassa vs waktu, pakan harian aktual vs baseline, dan
// distribusi alasan berhenti sesi adaptif. Recharts dipakai langsung (bukan
// wrapper TimeSeriesChart) karena wrapper itu memaksa selector 1h/6h/24h/7d/30d
// untuk stream sensor live — data di sini berupa deret harian sepanjang siklus
// budidaya (days), bukan rentang waktu yang bisa dipilih ulang.

import {
  ComposedChart,
  AreaChart,
  Area,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui";
import type { FcrMetrics, StopReasonKey } from "@/types/fcr";
import { format, parseISO, isValid } from "date-fns";

function shortDate(d: string): string {
  const parsed = parseISO(d);
  return isValid(parsed) ? format(parsed, "dd/MM") : d;
}

// ─── BIOMASSA VS WAKTU ─────────────────────────────────────────────────────
export function BiomassChart({ series }: { series: FcrMetrics["series"] }) {
  if (series.length === 0) {
    return (
      <Card>
        <CardHeader><CardTitle>Biomassa vs Waktu</CardTitle></CardHeader>
        <CardContent><p className="text-sm text-slate-400">Belum ada data sampling.</p></CardContent>
      </Card>
    );
  }
  const data = series.map((p) => ({ ...p, label: shortDate(p.date) }));
  return (
    <Card>
      <CardHeader><CardTitle>Biomassa vs Waktu</CardTitle></CardHeader>
      <CardContent>
        <ResponsiveContainer width="100%" height={260}>
          <AreaChart data={data} margin={{ top: 5, right: 10, left: 0, bottom: 5 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="currentColor" className="text-slate-200 dark:text-slate-700" />
            <XAxis dataKey="label" tick={{ fontSize: 11 }} stroke="currentColor" className="text-text-muted" />
            <YAxis tick={{ fontSize: 11 }} stroke="currentColor" className="text-text-muted" unit="g" />
            <Tooltip
              contentStyle={{ backgroundColor: "var(--color-surface, #fff)", border: "1px solid var(--color-border, #e2e8f0)", borderRadius: 8, fontSize: 12 }}
              formatter={(value, name) => [`${Math.round(Number(value))} g`, name]}
            />
            <Legend wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />
            <Area type="monotone" dataKey="biomassG" name="Biomassa" stroke="#3B82F6" fill="#3B82F6" fillOpacity={0.15} strokeWidth={2} />
          </AreaChart>
        </ResponsiveContainer>
      </CardContent>
    </Card>
  );
}

// ─── PAKAN HARIAN: AKTUAL VS BASELINE ──────────────────────────────────────
export function FeedDailyChart({ feedDaily }: { feedDaily: FcrMetrics["feedDaily"] }) {
  const hasBaseline = feedDaily.some((d) => d.baselineG != null);

  if (feedDaily.length === 0) {
    return (
      <Card>
        <CardHeader><CardTitle>Pakan Harian</CardTitle></CardHeader>
        <CardContent><p className="text-sm text-slate-400">Belum ada data pakan harian.</p></CardContent>
      </Card>
    );
  }

  if (!hasBaseline) {
    return (
      <Card>
        <CardHeader><CardTitle>Pakan Harian</CardTitle></CardHeader>
        <CardContent>
          <p className="text-sm text-amber-600 dark:text-amber-400">
            Baseline belum tercatat — jalankan sesi adaptif setelah kalibrasi untuk mulai membandingkan penghematan pakan.
          </p>
        </CardContent>
      </Card>
    );
  }

  const totalActual = feedDaily.reduce((s, d) => s + d.actualG, 0);
  const totalBaseline = feedDaily.reduce((s, d) => s + (d.baselineG ?? 0), 0);
  const savingsPercent = totalBaseline > 0 ? ((totalBaseline - totalActual) / totalBaseline) * 100 : null;

  const data = feedDaily.map((p) => ({ ...p, label: shortDate(p.date) }));

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between">
        <CardTitle>Pakan Harian: Aktual vs Baseline</CardTitle>
        {savingsPercent != null && (
          <span className={`text-sm font-semibold ${savingsPercent >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-500"}`}>
            {savingsPercent >= 0 ? "Hemat" : "Lebih boros"} {Math.abs(savingsPercent).toFixed(1)}%
          </span>
        )}
      </CardHeader>
      <CardContent>
        <ResponsiveContainer width="100%" height={260}>
          <ComposedChart data={data} margin={{ top: 5, right: 10, left: 0, bottom: 5 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="currentColor" className="text-slate-200 dark:text-slate-700" />
            <XAxis dataKey="label" tick={{ fontSize: 11 }} stroke="currentColor" className="text-text-muted" />
            <YAxis tick={{ fontSize: 11 }} stroke="currentColor" className="text-text-muted" unit="g" />
            <Tooltip
              contentStyle={{ backgroundColor: "var(--color-surface, #fff)", border: "1px solid var(--color-border, #e2e8f0)", borderRadius: 8, fontSize: 12 }}
              formatter={(value, name) => [`${Math.round(Number(value))} g`, name]}
            />
            <Legend wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />
            <Bar dataKey="actualG" name="Aktual" fill="#3B82F6" radius={[4, 4, 0, 0]} />
            <Line type="monotone" dataKey="baselineG" name="Baseline" stroke="#F59E0B" strokeWidth={2} dot={false} connectNulls />
          </ComposedChart>
        </ResponsiveContainer>
      </CardContent>
    </Card>
  );
}

// ─── DISTRIBUSI ALASAN BERHENTI SESI ADAPTIF — bukti utama skripsi ────────
// Bar horizontal native (div width%) — cukup untuk satu breakdown sederhana,
// konsisten dengan pola ProbsSparkline (feeder/page.tsx) yang juga tidak
// memakai Recharts untuk visual sesederhana ini.
const STOP_REASON_META: Record<StopReasonKey, { label: string; bar: string; text: string }> = {
  appetite_low: { label: "Nafsu Rendah (CV)", bar: "bg-amber-500", text: "text-amber-700 dark:text-amber-400" },
  leftover:     { label: "Sisa Pakan (CV)",   bar: "bg-orange-500", text: "text-orange-700 dark:text-orange-400" },
  max_cap:      { label: "Batas Maksimum",    bar: "bg-blue-500",  text: "text-blue-700 dark:text-blue-400" },
  manual:       { label: "Manual",            bar: "bg-slate-400", text: "text-slate-600 dark:text-slate-300" },
  error:        { label: "Error",             bar: "bg-red-500",   text: "text-red-700 dark:text-red-400" },
};

export function StopReasonsBreakdown({ stopReasons }: { stopReasons: FcrMetrics["stopReasons"] }) {
  const total = stopReasons.reduce((s, r) => s + r.count, 0);
  const cvStopped = stopReasons
    .filter((r) => r.reason === "appetite_low" || r.reason === "leftover")
    .reduce((s, r) => s + r.count, 0);
  const cvPercent = total > 0 ? (cvStopped / total) * 100 : null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Alasan Berhenti Sesi Pakan Adaptif</CardTitle>
      </CardHeader>
      <CardContent>
        {total === 0 ? (
          <p className="text-sm text-slate-400">Belum ada sesi pakan adaptif yang berhenti.</p>
        ) : (
          <div className="space-y-3">
            {cvPercent != null && (
              <p className="text-sm text-emerald-700 dark:text-emerald-400 font-medium">
                {cvPercent.toFixed(0)}% sesi dihentikan lebih awal oleh CV (nafsu rendah / sisa pakan)
              </p>
            )}
            {stopReasons.map((r) => {
              const meta = STOP_REASON_META[r.reason as StopReasonKey] ?? { label: r.reason, bar: "bg-slate-400", text: "text-slate-600" };
              const percent = total > 0 ? (r.count / total) * 100 : 0;
              return (
                <div key={r.reason}>
                  <div className="flex items-center justify-between text-sm mb-1">
                    <span className={`font-medium ${meta.text}`}>{meta.label}</span>
                    <span className="text-slate-500 dark:text-slate-400 font-mono text-xs">{r.count} ({percent.toFixed(0)}%)</span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-700 overflow-hidden">
                    <div className={`h-full rounded-full ${meta.bar}`} style={{ width: `${Math.max(2, percent)}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
