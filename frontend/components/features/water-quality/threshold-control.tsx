"use client";

import { useState, useEffect } from "react";
import { api } from "@/lib/api";

// ─── THRESHOLD CONTROL ───────────────────────────────────────────────────────
// Firmware defaults nyata: batas_atas 59 / batas_bawah 50 (config.h) — bukan 71/55.

const DEFAULT_TIMEOUT_ISI_MIN = 60;    // 3_600_000 ms
const DEFAULT_TIMEOUT_KURAS_MIN = 30;  // 1_800_000 ms

export function ThresholdControl({ nodeId }: { nodeId: string }) {
  const [batasAtas,       setBatasAtas]       = useState(59);
  const [batasBawah,      setBatasBawah]      = useState(50);
  const [batasNh3,        setBatasNh3]        = useState(1.50);
  const [batasKotor,      setBatasKotor]      = useState(18500);
  const [batasBersih,     setBatasBersih]     = useState(20000);
  const [timeoutIsiMin,   setTimeoutIsiMin]   = useState(DEFAULT_TIMEOUT_ISI_MIN);
  const [timeoutKurasMin, setTimeoutKurasMin] = useState(DEFAULT_TIMEOUT_KURAS_MIN);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    api.control.getThreshold(nodeId)
      .then((res) => {
        const d = res.data;
        if (d) {
          setBatasAtas(d.batas_atas);
          setBatasBawah(d.batas_bawah);
          setBatasNh3(d.batas_nh3);
          setBatasKotor(d.batas_kotor);
          setBatasBersih(d.batas_bersih);
          setTimeoutIsiMin(Math.round(d.timeout_isi_ms / 60_000));
          setTimeoutKurasMin(Math.round(d.timeout_kuras_ms / 60_000));
        }
      })
      .catch(() => {/* biarkan defaults jika backend tidak tersedia */})
      .finally(() => setLoading(false));
  }, [nodeId]);

  const handleApply = async () => {
    setSending(true);
    try {
      await api.control.threshold(nodeId, {
        batas_atas:   batasAtas,
        batas_bawah:  batasBawah,
        batas_nh3:    batasNh3,
        batas_kotor:  batasKotor,
        batas_bersih: batasBersih,
        timeout_isi_ms:   Math.round(timeoutIsiMin * 60_000),
        timeout_kuras_ms: Math.round(timeoutKurasMin * 60_000),
      });
    } finally {
      setSending(false);
    }
  };

  if (loading) {
    return <p className="text-sm text-muted-foreground">Memuat batas...</p>;
  }

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 items-center">
        <label className="text-sm text-muted-foreground">Batas Atas</label>
        <div className="flex items-center gap-2">
          <input type="number" value={batasAtas} onChange={e => setBatasAtas(Number(e.target.value))}
            className="w-24 rounded border px-2 py-1 text-sm" min={0} max={110} />
          <span className="text-sm text-muted-foreground">cm</span>
        </div>

        <label className="text-sm text-muted-foreground">Batas Bawah</label>
        <div className="flex items-center gap-2">
          <input type="number" value={batasBawah} onChange={e => setBatasBawah(Number(e.target.value))}
            className="w-24 rounded border px-2 py-1 text-sm" min={0} max={110} />
          <span className="text-sm text-muted-foreground">cm</span>
        </div>

        <label className="text-sm text-muted-foreground">Batas NH₃</label>
        <div className="flex items-center gap-2">
          <input type="number" value={batasNh3} onChange={e => setBatasNh3(Number(e.target.value))}
            className="w-24 rounded border px-2 py-1 text-sm" min={0} max={10} step={0.01} />
          <span className="text-sm text-muted-foreground">ppm</span>
        </div>

        <label className="text-sm text-muted-foreground">Batas Kotor ADC</label>
        <input type="number" value={batasKotor} onChange={e => setBatasKotor(Number(e.target.value))}
          className="w-24 rounded border px-2 py-1 text-sm" min={0} max={32767} />

        <label className="text-sm text-muted-foreground">Batas Bersih ADC</label>
        <input type="number" value={batasBersih} onChange={e => setBatasBersih(Number(e.target.value))}
          className="w-24 rounded border px-2 py-1 text-sm" min={0} max={32767} />

        <label className="text-sm text-muted-foreground">Timeout Pengisian</label>
        <div className="flex items-center gap-2">
          <input type="number" value={timeoutIsiMin} onChange={e => setTimeoutIsiMin(Number(e.target.value))}
            className="w-24 rounded border px-2 py-1 text-sm" min={1} max={360} />
          <span className="text-sm text-muted-foreground">menit</span>
        </div>

        <label className="text-sm text-muted-foreground">Timeout Pengurasan</label>
        <div className="flex items-center gap-2">
          <input type="number" value={timeoutKurasMin} onChange={e => setTimeoutKurasMin(Number(e.target.value))}
            className="w-24 rounded border px-2 py-1 text-sm" min={1} max={360} />
          <span className="text-sm text-muted-foreground">menit</span>
        </div>
      </div>

      <p className="text-xs text-slate-400 dark:text-slate-500">
        Timeout adalah batas maksimum durasi tiap fase pengurasan otomatis sebelum siklus dianggap gagal (ABORTED) — mencegah valve terbuka tanpa batas saat sensor level air tidak terbaca.
      </p>

      <button
        onClick={handleApply}
        disabled={sending}
        className="w-full rounded-lg bg-blue-600 hover:bg-blue-700 cursor-pointer py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
      >
        {sending ? 'Mengirim...' : 'Terapkan ke Firmware'}
      </button>
    </div>
  );
}
