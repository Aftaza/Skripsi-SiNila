'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { format } from 'date-fns';
import Link from 'next/link';
import { api } from '@/lib/api';
import { Card, Badge, Button } from '@/components/ui';
import { PageHeader } from '@/components/layout/page-header';
import type { CycleDto, SampleDto, FcrMetrics, CycleComparison } from '@/types/fcr';
import type { FeedingLog } from '@/types/sensor';
import { CycleHeader } from '@/components/features/analytics/cycle-header';
import { StatusBanner } from '@/components/features/analytics/status-banner';
import { MetricCards } from '@/components/features/analytics/metric-cards';
import { BiomassChart, FeedDailyChart, StopReasonsBreakdown } from '@/components/features/analytics/charts';
import { SamplingSection } from '@/components/features/analytics/sampling';
import { MortalityForm } from '@/components/features/analytics/mortality';
import { ComparisonTable } from '@/components/features/analytics/comparison-table';

// ─── SIKLUS: daftar + siklus terpilih ──────────────────────────────────────
function useCycles() {
  const [cycles, setCycles] = useState<CycleDto[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.cycles.getAll();
      const list = [...res.data].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
      setCycles(list);
      setSelectedId((prev) => {
        if (prev && list.some((c) => c.id === prev)) return prev;
        const active = list.find((c) => c.endedAt == null);
        return (active ?? list[0])?.id ?? null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat daftar siklus.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { refetch(); }, [refetch]);

  return { cycles, selectedId, setSelectedId, loading, error, refetch };
}

// ─── METRIK FCR untuk siklus terpilih ──────────────────────────────────────
function useFcrMetrics(cycleId: string | null) {
  const [metrics, setMetrics] = useState<FcrMetrics | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    if (!cycleId) { setMetrics(null); return; }
    setLoading(true);
    setError(null);
    try {
      const res = await api.cycles.getFcr(cycleId);
      setMetrics(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat metrik FCR.');
    } finally {
      setLoading(false);
    }
  }, [cycleId]);

  useEffect(() => { refetch(); }, [refetch]);

  return { metrics, loading, error, refetch };
}

// ─── SAMPLING untuk siklus terpilih ────────────────────────────────────────
function useSamples(cycleId: string | null) {
  const [samples, setSamples] = useState<SampleDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    if (!cycleId) { setSamples([]); return; }
    setLoading(true);
    setError(null);
    try {
      const res = await api.cycles.getSamples(cycleId);
      setSamples([...res.data].sort((a, b) => b.sampledAt.localeCompare(a.sampledAt)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat riwayat sampling.');
    } finally {
      setLoading(false);
    }
  }, [cycleId]);

  useEffect(() => { refetch(); }, [refetch]);

  return { samples, loading, error, refetch };
}

// ─── BANDING SIKLUS ─────────────────────────────────────────────────────────
function useComparison() {
  const [rows, setRows] = useState<CycleComparison[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.cycles.getComparison();
      setRows(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat banding siklus.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { refetch(); }, [refetch]);

  return { rows, loading, error, refetch };
}

// ─── LOG PEMBERIAN PAKAN + EKSPOR CSV — dipertahankan dari versi lama ──────
// feedAmount = counter dispense sejak boot node2 (feeder.h:5), BUKAN gram; label
// lama "Pakan (g)" salah dan menyesatkan. feedGrams (field baru, backend) adalah
// gram sebenarnya; null berarti dosis tercatat sebelum dispenser dikalibrasi.
function FeedingLogTable() {
  const [logs, setLogs] = useState<FeedingLog[]>([]);
  const [meta, setMeta] = useState({ page: 1, limit: 20, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);

  const fetchLogs = useCallback(async (p: number) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.telemetry.getFeeding({ nodeId: 'node2', page: p, limit: 20 });
      setLogs(res.data);
      setMeta(res.meta);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat log pakan.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchLogs(page); }, [page, fetchLogs]);

  function exportCsv() {
    const header = 'id,nodeId,counter,feedGrams,feedLevel,overrideStatus,durationSeconds,recordedAt';
    const rows = logs.map((l) =>
      [l.id, l.nodeId, l.feedAmount, l.feedGrams ?? '', l.feedLevel, l.overrideStatus, l.durationSeconds, l.recordedAt].join(',')
    );
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `feeding-log-${format(new Date(), 'yyyy-MM-dd')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <Card className="p-4">
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-semibold">Log Pemberian Pakan</h3>
        <Button variant="outline" size="sm" onClick={exportCsv} disabled={logs.length === 0}>
          Unduh CSV
        </Button>
      </div>
      {loading ? (
        <p className="text-slate-400 text-sm">Memuat...</p>
      ) : error ? (
        <p className="text-red-500 text-sm">{error}</p>
      ) : logs.length === 0 ? (
        <p className="text-slate-400 text-sm">Belum ada data log pakan.</p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-slate-500 border-b">
                  <th className="pb-2 pr-4">Waktu</th>
                  <th className="pb-2 pr-4">Pakan (g)</th>
                  <th className="pb-2 pr-4">Counter</th>
                  <th className="pb-2 pr-4">Level (%)</th>
                  <th className="pb-2 pr-4">Durasi</th>
                  <th className="pb-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((log) => (
                  <tr key={log.id} className="border-b last:border-0 hover:bg-slate-50 dark:hover:bg-slate-700/50">
                    <td className="py-2 pr-4 font-mono text-xs whitespace-nowrap">
                      {new Date(log.recordedAt).toLocaleString('id-ID')}
                    </td>
                    <td className="py-2 pr-4 font-mono text-xs">{log.feedGrams != null ? log.feedGrams.toFixed(1) : '—'}</td>
                    <td className="py-2 pr-4 font-mono text-xs text-slate-400">{log.feedAmount ?? '--'}</td>
                    <td className="py-2 pr-4">{log.feedLevel != null ? log.feedLevel.toFixed(1) : '--'}</td>
                    <td className="py-2 pr-4">{log.durationSeconds}s</td>
                    <td className="py-2">
                      <Badge className={log.overrideStatus ? 'bg-yellow-100 text-yellow-700' : 'bg-green-100 text-green-700'}>
                        {log.overrideStatus ? 'Override' : 'Normal'}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between mt-4 text-sm text-slate-500">
            <span>Total: {meta.total} record</span>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1}>
                Sebelumnya
              </Button>
              <span>Hal. {page}</span>
              <Button variant="outline" size="sm" onClick={() => setPage((p) => p + 1)} disabled={page * meta.limit >= meta.total}>
                Berikutnya
              </Button>
            </div>
          </div>
        </>
      )}
    </Card>
  );
}

// ─── HALAMAN ────────────────────────────────────────────────────────────────
export default function AnalyticsPage() {
  const { cycles, selectedId, setSelectedId, loading: cyclesLoading, error: cyclesError, refetch: refetchCycles } = useCycles();
  const { metrics, loading: metricsLoading, error: metricsError, refetch: refetchMetrics } = useFcrMetrics(selectedId);
  const { samples, loading: samplesLoading, error: samplesError, refetch: refetchSamples } = useSamples(selectedId);
  const { rows: comparisonRows, loading: comparisonLoading, error: comparisonError, refetch: refetchComparison } = useComparison();

  const selectedCycle = useMemo(() => cycles.find((c) => c.id === selectedId) ?? null, [cycles, selectedId]);

  function handleCycleClosed() {
    refetchCycles();
    refetchMetrics();
    refetchComparison();
  }

  function handleSamplingChanged() {
    refetchSamples();
    refetchMetrics();
  }

  function handleMortalityChanged() {
    refetchMetrics();
  }

  return (
    <div className="p-6 space-y-6">
      <PageHeader title="Analitik FCR" description="Konversi pakan, pertumbuhan, dan bukti efisiensi loop adaptif per siklus budidaya." />

      {cyclesLoading ? (
        <p className="text-slate-400 text-sm">Memuat siklus...</p>
      ) : cyclesError ? (
        <p className="text-red-500 text-sm">{cyclesError}</p>
      ) : cycles.length === 0 ? (
        <Card className="p-6">
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Belum ada siklus budidaya. Buat siklus baru lewat{' '}
            <Link href="/settings" className="text-blue-600 hover:underline">Pengaturan &gt; Profil Budidaya</Link>.
          </p>
        </Card>
      ) : (
        <>
          <CycleHeader cycles={cycles} selectedId={selectedId} onSelect={setSelectedId} onClosed={handleCycleClosed} />

          {metricsLoading ? (
            <p className="text-slate-400 text-sm">Memuat metrik...</p>
          ) : metricsError ? (
            <p className="text-red-500 text-sm">{metricsError}</p>
          ) : metrics && selectedCycle ? (
            <>
              <StatusBanner status={metrics.status} />
              <MetricCards metrics={metrics} />
              <StopReasonsBreakdown stopReasons={metrics.stopReasons} />

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <BiomassChart series={metrics.series} />
                <FeedDailyChart feedDaily={metrics.feedDaily} />
              </div>

              <SamplingSection
                cycleId={selectedCycle.id}
                samples={samples}
                loading={samplesLoading}
                error={samplesError}
                onChanged={handleSamplingChanged}
              />

              <MortalityForm cycleId={selectedCycle.id} onChanged={handleMortalityChanged} />
            </>
          ) : null}
        </>
      )}

      <ComparisonTable rows={comparisonRows} loading={comparisonLoading} error={comparisonError} />

      <FeedingLogTable />
    </div>
  );
}
