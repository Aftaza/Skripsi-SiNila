"use client";

import React, { useState } from "react";
import { api } from "@/lib/api";

// ─── SAMPLING CONTROL ────────────────────────────────────────────────────────

export const SAMPLING_STATE_LABELS: Record<string, { label: string; color: string }> = {
  IDLE:   { label: 'Menunggu',   color: 'bg-slate-100 text-slate-600' },
  RINSE:  { label: 'Membilas',   color: 'bg-blue-100 text-blue-700' },
  FILL:   { label: 'Mengisi',    color: 'bg-cyan-100 text-cyan-700' },
  SETTLE: { label: 'Mendiamkan', color: 'bg-yellow-100 text-yellow-700' },
  READ:   { label: 'Membaca pH', color: 'bg-green-100 text-green-700' },
  DRAIN:  { label: 'Menguras',   color: 'bg-orange-100 text-orange-700' },
};

export function SamplingControl({ nodeId, samplingMode, samplingState }: {
  nodeId: string;
  samplingMode?: string | null;
  samplingState?: string | null;
}) {
  const [samplesPerDay, setSamplesPerDay] = useState(288);
  const [showAdvanced, setShowAdvanced]   = useState(false);
  const [rinseMs,  setRinseMs]  = useState(20000);
  const [fillMs,   setFillMs]   = useState(30000);
  const [settleMs, setSettleMs] = useState(20000);
  const [readMs,   setReadMs]   = useState(10000);
  const [drainMs,  setDrainMs]  = useState(30000);
  const [sending, setSending] = useState(false);

  const MAX_SAMPLES = 720;
  const clamped = Math.min(samplesPerDay, MAX_SAMPLES);
  const intervalSec = Math.round(86400 / Math.max(1, clamped));
  const stateInfo = SAMPLING_STATE_LABELS[samplingState ?? 'IDLE'] ?? SAMPLING_STATE_LABELS['IDLE'];

  const handleApply = async () => {
    setSending(true);
    try {
      await api.control.node1Sampling({ samplesPerDay: clamped, rinseMs, fillMs, settleMs, readMaxMs: readMs, drainMs });
    } finally {
      setSending(false);
    }
  };

  void nodeId;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <span className="text-xs text-slate-500">Status Sampling:</span>
        <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${stateInfo.color}`}>
          {stateInfo.label}
        </span>
        {samplingMode === 'MANUAL' && (
          <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-purple-100 text-purple-700">
            MODE TES
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 items-center">
        <label className="text-sm text-muted-foreground">Target pH/hari</label>
        <div className="flex items-center gap-2">
          <input
            type="number" value={samplesPerDay}
            onChange={e => setSamplesPerDay(Number(e.target.value))}
            className="w-24 rounded border px-2 py-1 text-sm" min={1} max={720}
          />
          <span className="text-xs text-slate-400">max 720</span>
        </div>

        <label className="text-sm text-muted-foreground">Interval otomatis</label>
        <span className="text-sm font-mono">
          {intervalSec >= 60
            ? `${Math.floor(intervalSec / 60)}m ${intervalSec % 60}s`
            : `${intervalSec}s`}
          {samplesPerDay > MAX_SAMPLES && (
            <span className="ml-2 text-xs text-amber-600">diklem ke {MAX_SAMPLES}</span>
          )}
        </span>
      </div>

      <button
        onClick={() => setShowAdvanced(v => !v)}
        className="text-xs text-blue-600 hover:underline cursor-pointer"
      >
        {showAdvanced ? '▲ Sembunyikan' : '▼ Pengaturan lanjutan (timing ms)'}
      </button>

      {showAdvanced && (
        <div className="grid grid-cols-2 gap-3 items-center text-sm border border-slate-200 dark:border-slate-700 rounded-lg p-3">
          {(
            [
              ['Bilas (ms)', rinseMs,  setRinseMs],
              ['Isi (ms)',   fillMs,   setFillMs],
              ['Diam (ms)',  settleMs, setSettleMs],
              ['Baca (ms)',  readMs,   setReadMs],
              ['Kuras (ms)', drainMs,  setDrainMs],
            ] as [string, number, (v: number) => void][]
          ).map(([label, val, setter]) => (
            <React.Fragment key={label}>
              <label className="text-muted-foreground">{label}</label>
              <input
                type="number" value={val}
                onChange={e => setter(Number(e.target.value))}
                className="w-28 rounded border px-2 py-1 text-sm" min={1000} step={1000}
              />
            </React.Fragment>
          ))}
        </div>
      )}

      <button
        onClick={handleApply}
        disabled={sending}
        className="w-full rounded-lg bg-blue-600 hover:bg-blue-700 cursor-pointer py-2 text-sm font-medium text-white disabled:opacity-50"
      >
        {sending ? 'Mengirim...' : 'Terapkan ke Firmware'}
      </button>
    </div>
  );
}
