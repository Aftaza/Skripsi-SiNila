"use client";

// Form pencatatan mortalitas: tanggal, jumlah mati, bobot rata-rata (opsional), sebab.

import { useState, type FormEvent } from "react";
import { Card, Button, Input } from "@/components/ui";
import { api } from "@/lib/api";
import { format } from "date-fns";

export function MortalityForm({ cycleId, onChanged }: { cycleId: string; onChanged: () => void }) {
  const [recordedAt, setRecordedAt] = useState(() => format(new Date(), "yyyy-MM-dd"));
  const [deadCount, setDeadCount] = useState("");
  const [avgWeightG, setAvgWeightG] = useState("");
  const [cause, setCause] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const deadCountNum = Number(deadCount);
  const invalid = !recordedAt || !(deadCountNum > 0);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (invalid || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      await api.cycles.addMortality(cycleId, {
        recordedAt: new Date(recordedAt).toISOString(),
        deadCount: deadCountNum,
        avgWeightG: avgWeightG ? Number(avgWeightG) : null,
        cause: cause || null,
      });
      setDeadCount("");
      setAvgWeightG("");
      setCause("");
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
      onChanged();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Gagal menyimpan mortalitas.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="p-4">
      <h3 className="font-semibold text-text-primary dark:text-slate-100 mb-4">Catat Mortalitas</h3>
      <form onSubmit={handleSubmit} className="grid grid-cols-2 sm:grid-cols-4 gap-3 items-end">
        <Input label="Tanggal" type="date" value={recordedAt} onChange={(e) => setRecordedAt(e.target.value)} />
        <Input label="Jumlah Mati (ekor)" type="number" min={1} value={deadCount} onChange={(e) => setDeadCount(e.target.value)} />
        <Input label="Bobot Rata-rata (g, opsional)" type="number" min={0} step="0.1" value={avgWeightG} onChange={(e) => setAvgWeightG(e.target.value)} />
        <Input label="Sebab (opsional)" value={cause} onChange={(e) => setCause(e.target.value)} />
        <div className="col-span-2 sm:col-span-4">
          <Button type="submit" size="sm" variant="outline" disabled={invalid || saving}>
            {saved ? "Tersimpan!" : saving ? "Menyimpan..." : "Catat Mortalitas"}
          </Button>
        </div>
      </form>
      {saveError && <p className="text-xs text-red-500 mt-3">{saveError}</p>}
    </Card>
  );
}
