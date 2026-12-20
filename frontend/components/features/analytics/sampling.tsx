"use client";

// Form sampling bobot (tanggal, jumlah ekor, total gram -> rata-rata g/ekor live)
// + tabel riwayat sampling dengan hapus.

import { useState, type FormEvent } from "react";
import { Card, Button, Input, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import type { SampleDto } from "@/types/fcr";
import { format, parseISO } from "date-fns";

export function SamplingSection({
  cycleId,
  samples,
  loading,
  error,
  onChanged,
}: {
  cycleId: string;
  samples: SampleDto[];
  loading: boolean;
  error: string | null;
  onChanged: () => void;
}) {
  const [sampledAt, setSampledAt] = useState(() => format(new Date(), "yyyy-MM-dd"));
  const [fishCount, setFishCount] = useState("");
  const [totalWeightG, setTotalWeightG] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const fishCountNum = Number(fishCount);
  const totalWeightNum = Number(totalWeightG);
  const liveAvg = fishCountNum > 0 && totalWeightNum > 0 ? totalWeightNum / fishCountNum : null;
  const invalid = !sampledAt || !(fishCountNum > 0) || !(totalWeightNum > 0);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (invalid || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      await api.cycles.addSample(cycleId, {
        sampledAt: new Date(sampledAt).toISOString(),
        fishCount: fishCountNum,
        totalWeightG: totalWeightNum,
        note: note || null,
      });
      setFishCount("");
      setTotalWeightG("");
      setNote("");
      onChanged();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Gagal menyimpan sampling.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(sampleId: string) {
    if (deletingId) return;
    if (!window.confirm("Hapus data sampling ini?")) return;
    setDeletingId(sampleId);
    try {
      await api.cycles.deleteSample(cycleId, sampleId);
      onChanged();
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <Card className="p-4">
      <h3 className="font-semibold text-text-primary dark:text-slate-100 mb-4">Sampling Bobot Ikan</h3>
      <form onSubmit={handleSubmit} className="grid grid-cols-2 sm:grid-cols-4 gap-3 items-end mb-4">
        <Input label="Tanggal" type="date" value={sampledAt} onChange={(e) => setSampledAt(e.target.value)} />
        <Input label="Jumlah Ekor" type="number" min={1} value={fishCount} onChange={(e) => setFishCount(e.target.value)} />
        <Input label="Total Bobot (g)" type="number" min={0.1} step="0.1" value={totalWeightG} onChange={(e) => setTotalWeightG(e.target.value)} />
        <Input label="Catatan (opsional)" value={note} onChange={(e) => setNote(e.target.value)} />
        <div className="col-span-2 sm:col-span-4 flex items-center justify-between">
          <p className="text-sm text-slate-500">
            Rata-rata: <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">{liveAvg != null ? `${liveAvg.toFixed(1)} g/ekor` : "—"}</span>
          </p>
          <Button type="submit" size="sm" disabled={invalid || saving}>
            {saving ? "Menyimpan..." : "Tambah Sampling"}
          </Button>
        </div>
      </form>
      {saveError && <p className="text-xs text-red-500 mb-3">{saveError}</p>}

      <div className="overflow-y-auto max-h-[280px] pr-1">
        {loading ? (
          <div className="space-y-3 py-2">
            {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-6 w-full" />)}
          </div>
        ) : error ? (
          <p className="text-red-500 text-sm py-4">{error}</p>
        ) : samples.length === 0 ? (
          <p className="text-slate-400 text-sm py-4">Belum ada data sampling.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-white dark:bg-slate-800 z-10">
              <tr className="text-left text-slate-500 border-b">
                <th className="pb-2">Tanggal</th>
                <th className="pb-2">Ekor</th>
                <th className="pb-2">Total (g)</th>
                <th className="pb-2">Rata-rata (g/ekor)</th>
                <th className="pb-2"></th>
              </tr>
            </thead>
            <tbody>
              {samples.map((s) => (
                <tr key={s.id} className="border-b last:border-0 hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                  <td className="py-2 font-mono text-xs">{format(parseISO(s.sampledAt), "dd/MM/yyyy")}</td>
                  <td className="py-2 font-mono text-xs">{s.fishCount}</td>
                  <td className="py-2 font-mono text-xs">{s.totalWeightG.toFixed(1)}</td>
                  <td className="py-2 font-mono text-xs">{s.avgWeightG.toFixed(1)}</td>
                  <td className="py-2 text-right">
                    <button
                      onClick={() => handleDelete(s.id)}
                      disabled={deletingId === s.id}
                      className="text-red-500 hover:text-red-700 text-xs disabled:opacity-50"
                    >
                      {deletingId === s.id ? "Menghapus..." : "Hapus"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </Card>
  );
}
