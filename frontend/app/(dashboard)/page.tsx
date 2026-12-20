"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { api } from "@/lib/api";
import { uploadsUrl } from "@/lib/utils";
import type { CycleDto, FcrMetrics } from "@/types/fcr";
import { PageHeader } from "@/components/layout/page-header";
import { NodeStatusCard } from "@/components/features/dashboard/node-status-card";
import { SensorSummaryCard } from "@/components/features/dashboard/sensor-summary-card";
import { RecentAlerts } from "@/components/features/dashboard/recent-alerts";
import { QuickActions } from "@/components/features/dashboard/quick-actions";
import { useSensorData } from "@/hooks/use-sensor-data";
import { useNodeStatus } from "@/hooks/use-node-status";
import { useSensorStore } from "@/stores/sensor-store";
import { useSnapshotStore } from "@/stores/snapshot-store";
import { Card } from "@/components/ui/card";

/* ─── Widget: Status Pakan ───────────────────────────── */
function StatusPakanWidget() {
  const feeding = useSensorStore((s) => s.feeding);
  if (!feeding) return null;
  return (
    <Card className="p-4">
      <h3 className="font-semibold mb-3">Status Pakan</h3>
      <div className="space-y-2 text-sm">
        <div className="flex items-center justify-between">
          <span>Level Pakan</span>
          <span className="font-mono">{feeding.feedLevel != null ? `${feeding.feedLevel.toFixed(1)}%` : "--"}</span>
        </div>
      </div>
    </Card>
  );
}

/* ─── Widget: FCR Ringkas ─────────────────────────────
   Dulu membaca localStorage 'sinila_fcr_profile'. Sejak profil budidaya pindah
   ke DB (Phase 9), kunci itu tidak ada lagi penulisnya, sehingga widget selamanya
   menyuruh "isi profil di Pengaturan" walau profilnya sudah diisi. Sekarang
   membaca siklus aktif dari API, sumber yang sama dengan halaman Analitik. */
function FcrRingkasWidget() {
  const [cycle, setCycle] = useState<CycleDto | null>(null);
  const [metrics, setMetrics] = useState<FcrMetrics | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const active = await api.cycles.getActive();
        if (cancelled || !active.data) return;
        setCycle(active.data);
        // FCR gagal dimuat bukan alasan menyembunyikan target siklusnya.
        try {
          const fcr = await api.cycles.getFcr(active.data.id);
          if (!cancelled) setMetrics(fcr.data);
        } catch { /* biarkan metrics null */ }
      } catch {
        if (!cancelled) setCycle(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  return (
    <Card className="p-4">
      <h3 className="font-semibold mb-2">FCR Ringkas</h3>
      {loading ? (
        <p className="text-sm text-slate-400">Memuat...</p>
      ) : !cycle ? (
        <p className="text-sm text-slate-400">
          Belum ada siklus aktif. Mulai di <Link href="/settings" className="text-blue-500 underline">Pengaturan</Link>.
        </p>
      ) : (
        <div className="text-sm space-y-0.5">
          <p className="text-slate-500 dark:text-slate-400 text-xs">{cycle.name}</p>
          <p>
            FCR aktual:{' '}
            <span className="font-mono font-bold">{metrics?.fcr != null ? metrics.fcr.toFixed(2) : '—'}</span>
            <span className="text-slate-400"> / target {cycle.targetFcr}</span>
          </p>
          {metrics != null && metrics.status !== 'ok' && (
            <p className="text-xs text-amber-600 dark:text-amber-400">
              {metrics.status === 'no_calibration'
                ? 'Dispenser belum dikalibrasi.'
                : metrics.status === 'insufficient_samples'
                  ? 'Butuh minimal 2 sampling bobot.'
                  : 'Belum ada pertambahan biomassa.'}
            </p>
          )}
          <Link href="/analytics" className="text-blue-500 underline text-xs">Buka Analitik FCR</Link>
        </div>
      )}
    </Card>
  );
}

/* ─── Widget: Snapshot Preview ───────────────────────── */
function SnapshotPreviewWidget() {
  const latest = useSnapshotStore((s) => s.latest);
  const router = useRouter();
  if (!latest) return null;
  return (
    <Card
      className="p-4 cursor-pointer hover:ring-2 ring-blue-500/30 transition"
      onClick={() => router.push('/vision')}
      role="button"
      aria-label="Buka halaman Vision"
    >
      <h3 className="font-semibold mb-2">Snapshot Terakhir</h3>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={uploadsUrl(latest.url)} alt="Snapshot terakhir" className="w-full h-32 object-cover rounded" />
      <p className="text-xs text-slate-400 mt-1">{new Date(latest.uploadedAt).toLocaleString('id-ID')}</p>
    </Card>
  );
}

/* ─── Page ───────────────────────────────────────────── */
export default function DashboardPage() {
  const { waterQuality, feeding, appetite } = useSensorData();
  const nodes = useNodeStatus();

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Overview"
        description="Ringkasan pemantauan sistem IoT kolam bioflok"
      />

      {/* Node Status Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 mb-6">
        {nodes.map((node) => (
          <NodeStatusCard
            key={node.id}
            node={node}
            waterQuality={waterQuality}
            feeding={feeding}
            appetite={appetite}
          />
        ))}
      </div>

      {/* Sensor Summary */}
      <div className="mb-6">
        <SensorSummaryCard data={waterQuality} />
      </div>

      {/* Additional Widgets */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 mb-6">
        <StatusPakanWidget />
        <FcrRingkasWidget />
        <SnapshotPreviewWidget />
      </div>

      {/* Alerts + Quick Actions */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <RecentAlerts />
        <QuickActions />
      </div>
    </div>
  );
}
