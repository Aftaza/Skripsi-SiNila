"use client";

import React, { useState, useEffect, useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle, Button } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import { api } from "@/lib/api";
import { Download, ChevronLeft, ChevronRight, Database } from "lucide-react";
import type { WaterQualityReading } from "@/types/sensor";

// ─── RAW DATA TAB ────────────────────────────────────────────────────────────

const RAW_DATA_LIMIT = 25;

function toDateInputValue(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function startOfDayIso(dateStr: string): string {
  return new Date(`${dateStr}T00:00:00.000Z`).toISOString();
}

function endOfDayIso(dateStr: string): string {
  return new Date(`${dateStr}T23:59:59.999Z`).toISOString();
}

export function RawDataTable({ nodeId }: { nodeId: string }) {
  const today = useMemo(() => new Date(), []);
  const weekAgo = useMemo(() => new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000), [today]);

  const [startDate, setStartDate] = useState(toDateInputValue(weekAgo));
  const [endDate, setEndDate] = useState(toDateInputValue(today));
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<WaterQualityReading[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function fetchRows() {
      setLoading(true);
      setError(null);
      try {
        const res = await api.telemetry.getWaterQuality({
          nodeId,
          page,
          limit: RAW_DATA_LIMIT,
          startDate: startOfDayIso(startDate),
          endDate: endOfDayIso(endDate),
        });
        if (cancelled) return;
        setRows(res.data);
        setTotal(res.meta?.total ?? res.data.length);
      } catch {
        if (!cancelled) setError("Gagal memuat data mentah.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    fetchRows();
    return () => { cancelled = true; };
  }, [nodeId, page, startDate, endDate]);

  const totalPages = Math.max(1, Math.ceil(total / RAW_DATA_LIMIT));

  const handleFilterChange = (setter: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setter(e.target.value);
    setPage(1);
  };

  const csvUrl = api.telemetry.exportWaterQualityCsv({
    nodeId,
    startDate: startOfDayIso(startDate),
    endDate: endOfDayIso(endDate),
  });

  const columns: { header: string; render: (r: WaterQualityReading) => React.ReactNode }[] = [
    { header: "Waktu",            render: (r) => <span className="font-mono text-xs">{formatDateTime(r.recordedAt)}</span> },
    { header: "pH",               render: (r) => r.phValue?.toFixed(2) ?? "–" },
    { header: "pH (V)",           render: (r) => r.phVoltage?.toFixed(3) ?? "–" },
    { header: "Suhu Air (°C)",    render: (r) => r.temperatureValue?.toFixed(1) ?? "–" },
    { header: "Suhu Box (°C)",    render: (r) => r.boxTemperature?.toFixed(1) ?? "–" },
    { header: "NH₃ (ppm)",        render: (r) => r.ammoniaPpm?.toFixed(3) ?? "–" },
    { header: "Status NH₃",       render: (r) => r.ammoniaStatus ?? "–" },
    { header: "MQ135 ADC",        render: (r) => r.mq135Adc ?? "–" },
    { header: "MQ135 (V)",        render: (r) => r.mq135Voltage?.toFixed(3) ?? "–" },
    { header: "MQ135 Rs (kΩ)",    render: (r) => r.mq135Rs?.toFixed(2) ?? "–" },
    { header: "MQ135 Rasio",      render: (r) => r.mq135Ratio?.toFixed(3) ?? "–" },
    { header: "Turbidity ADC",    render: (r) => r.turbidityAdc ?? "–" },
    { header: "Turbidity (V)",    render: (r) => r.turbidityVoltage?.toFixed(3) ?? "–" },
    { header: "Status Turbidity", render: (r) => r.turbidityStatus ?? "–" },
    { header: "Level Air (cm)",   render: (r) => r.waterLevel?.toFixed(1) ?? "–" },
    { header: "Valve Isi",        render: (r) => (r.valveIsiStatus ? "Buka" : "Tutup") },
    { header: "Valve Kuras",      render: (r) => (r.valveKurasStatus ? "Buka" : "Tutup") },
    { header: "Mode",             render: (r) => r.waterMode ?? "–" },
    { header: "Status Kolam",     render: (r) => r.statusKolam ?? "–" },
  ];

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <CardTitle className="flex items-center gap-2">
            <Database className="h-4 w-4 text-slate-500" />
            Data Mentah Telemetry
          </CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              value={startDate}
              max={endDate}
              onChange={handleFilterChange(setStartDate)}
              className="rounded border px-2 py-1 text-sm bg-white dark:bg-slate-800"
            />
            <span className="text-sm text-muted-foreground">s/d</span>
            <input
              type="date"
              value={endDate}
              min={startDate}
              max={toDateInputValue(today)}
              onChange={handleFilterChange(setEndDate)}
              className="rounded border px-2 py-1 text-sm bg-white dark:bg-slate-800"
            />
            <a
              href={csvUrl}
              download
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 cursor-pointer px-3 py-1.5 text-sm font-medium text-white transition-colors"
            >
              <Download className="h-4 w-4" />
              Unduh CSV
            </a>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <p className="text-xs text-slate-400 dark:text-slate-500 mb-3">
          Menampilkan data sensor mentah (ADC, voltage, resistansi) dan hasil kalkulasi node {nodeId} — total {total.toLocaleString("id-ID")} entri.
        </p>

        {error ? (
          <p className="text-red-500 text-sm py-4">{error}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm whitespace-nowrap">
              <thead>
                <tr className="text-left text-slate-500 border-b">
                  {columns.map((c) => (
                    <th key={c.header} className="pb-2 pr-4 font-medium">{c.header}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  Array.from({ length: 8 }).map((_, i) => (
                    <tr key={i} className="border-b last:border-0">
                      {columns.map((c, j) => (
                        <td key={j} className="py-2.5 pr-4">
                          <div className="h-4 w-16 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
                        </td>
                      ))}
                    </tr>
                  ))
                ) : rows.length === 0 ? (
                  <tr>
                    <td colSpan={columns.length} className="py-6 text-center text-slate-400 text-sm">
                      Tidak ada data pada rentang tanggal ini.
                    </td>
                  </tr>
                ) : (
                  rows.map((r) => (
                    <tr key={r.id} className="border-b last:border-0 hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-colors">
                      {columns.map((c, j) => (
                        <td key={j} className="py-2.5 pr-4">{c.render(r)}</td>
                      ))}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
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
