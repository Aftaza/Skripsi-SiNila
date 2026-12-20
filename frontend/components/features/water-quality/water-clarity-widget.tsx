"use client";

import { useState, useEffect } from "react";
import { api } from "@/lib/api";
import { Droplet } from "lucide-react";

// ─── WATER CLARITY WIDGET (Phase 2) ──────────────────────────────────────────

export function WaterClarityWidget() {
  const [data, setData] = useState<{
    status: string;
    clarityIndex: number | null;
    snapshotFilename: string | null;
    recordedAt: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.waterClarity.getLatest('node3')
      .then(res => setData(res.data ?? null))
      .catch(() => { /* backend belum ada */ })
      .finally(() => setLoading(false));
  }, []);

  const BACKEND_URL = (process.env.NEXT_PUBLIC_API_URL ?? '/api').replace('/api', '');

  if (loading) return <div className="h-16 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />;

  if (!data) return (
    <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-600 p-4 text-center space-y-1">
      <Droplet className="h-5 w-5 text-slate-400 mx-auto" />
      <p className="text-xs text-slate-500 font-medium">Kejernihan Air (Kamera Node3)</p>
      <p className="text-xs text-slate-400">Menunggu analisis pertama… (Phase 2)</p>
    </div>
  );

  const isKeruh = data.status === 'KERUH';
  const ageH = Math.round((Date.now() - new Date(data.recordedAt).getTime()) / 3_600_000);

  return (
    <div className={`rounded-xl border p-4 space-y-2 ${
      isKeruh
        ? 'border-amber-300 bg-amber-50 dark:bg-amber-900/10'
        : 'border-green-300 bg-green-50 dark:bg-green-900/10'
    }`}>
      <div className="flex items-center justify-between">
        <p className="text-xs text-slate-500">Kejernihan Air (Kamera)</p>
        <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
          isKeruh ? 'bg-amber-100 text-amber-700' : 'bg-green-100 text-green-700'
        }`}>
          {data.status}
        </span>
      </div>
      {data.clarityIndex != null && (
        <p className="text-2xl font-mono font-bold">
          {data.clarityIndex.toFixed(1)}
          <span className="text-sm font-normal text-slate-500 ml-1">/ 100</span>
        </p>
      )}
      {data.snapshotFilename && (
        <img
          src={`${BACKEND_URL}/uploads/snapshots/${data.snapshotFilename}`}
          alt="snapshot kejernihan"
          className="w-full max-h-32 object-cover rounded-lg cursor-pointer"
          onClick={() => window.open(`${BACKEND_URL}/uploads/snapshots/${data.snapshotFilename}`, '_blank')}
        />
      )}
      <p className="text-xs text-slate-400">
        Diperbarui {ageH > 0 ? `${ageH}j lalu` : 'baru saja'}
      </p>
    </div>
  );
}
