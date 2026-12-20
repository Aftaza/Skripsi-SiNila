"use client";

import { useState, useEffect } from "react";
import { Badge, Button } from "@/components/ui";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api";
import type { ClaritySchedule } from "@/types/sensor";

// ─── CLARITY SCHEDULE CONTROL (Phase 6) ─────────────────────────────────────

const CLARITY_WINDOW_MIN = 9 * 60;  // 09:00
const CLARITY_WINDOW_MAX = 15 * 60; // 15:00

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function entryToTimeValue(e: { hour: number; minute: number }): string {
  return `${pad2(e.hour)}:${pad2(e.minute)}`;
}

/** Klem waktu ke jendela 09:00–15:00 WIB (§0.1, §1 PLAN Phase 6). */
function clampToClarityWindow(hour: number, minute: number): { hour: number; minute: number } {
  const total = Math.min(CLARITY_WINDOW_MAX, Math.max(CLARITY_WINDOW_MIN, hour * 60 + minute));
  return { hour: Math.floor(total / 60), minute: total % 60 };
}

export function ClarityScheduleControl() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [entries, setEntries] = useState<{ hour: number; minute: number }[]>([]);
  const [lastGood, setLastGood] = useState<ClaritySchedule | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [triggering, setTriggering] = useState(false);
  const [triggeredFlash, setTriggeredFlash] = useState(false);

  useEffect(() => {
    api.claritySchedule.get()
      .then((res) => {
        setEnabled(res.data.enabled);
        setEntries(res.data.entries);
        setLastGood(res.data);
      })
      .catch(() => { setEnabled(false); setEntries([]); }) // backend belum ada
      .finally(() => setLoading(false));
  }, []);

  function addEntry() {
    if (entries.length >= 3) return;
    setEntries((prev) => [...prev, { hour: 9, minute: 0 }]);
  }

  function removeEntry(idx: number) {
    setEntries((prev) => prev.filter((_, i) => i !== idx));
  }

  function updateEntry(idx: number, value: string) {
    const [h, m] = value.split(":").map(Number);
    if (Number.isNaN(h) || Number.isNaN(m)) return;
    const clamped = clampToClarityWindow(h, m);
    setEntries((prev) => prev.map((e, i) => (i === idx ? clamped : e)));
  }

  async function save() {
    if (saving || enabled === null) return;
    setSaving(true);
    try {
      const res = await api.claritySchedule.update({ enabled, entries });
      setEnabled(res.data.enabled);
      setEntries(res.data.entries);
      setLastGood(res.data);
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 3000);
    } catch {
      // revert ke state tersimpan terakhir jika PUT gagal
      if (lastGood) { setEnabled(lastGood.enabled); setEntries(lastGood.entries); }
    } finally {
      setSaving(false);
    }
  }

  async function triggerNow() {
    if (triggering) return;
    setTriggering(true);
    try {
      await api.control.clarityInferenceNow();
      setTriggeredFlash(true);
      setTimeout(() => setTriggeredFlash(false), 3000);
    } catch {
      // biarkan; backend belum deploy atau gagal — user bisa coba lagi
    } finally {
      setTriggering(false);
    }
  }

  if (loading) return <p className="text-sm text-muted-foreground">Memuat jadwal...</p>;

  return (
    <div className="space-y-6">
      {/* Toggle */}
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium">Jadwal Otomatis</span>
          <Badge className={
            enabled
              ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400"
              : "bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-400"
          }>
            {enabled ? "Aktif" : "Nonaktif"}
          </Badge>
        </div>
        <div className="flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden ml-auto">
          {([true, false] as const).map((val) => (
            <button
              key={String(val)}
              disabled={enabled === val}
              onClick={() => setEnabled(val)}
              className={cn(
                "px-4 py-1.5 text-sm font-medium transition-colors cursor-pointer",
                enabled === val
                  ? "bg-blue-600 text-white"
                  : "bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700"
              )}
            >
              {val ? "Aktifkan" : "Nonaktifkan"}
            </button>
          ))}
        </div>
      </div>

      {/* Slots */}
      <div>
        <h4 className="text-sm font-medium mb-2">Slot Waktu (09:00–15:00 WIB, maks 3)</h4>
        <div className="space-y-2 mb-2">
          {entries.map((entry, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <input
                type="time"
                min="09:00"
                max="15:00"
                value={entryToTimeValue(entry)}
                onChange={(e) => updateEntry(idx, e.target.value)}
                className="border rounded px-2 py-1 text-sm font-mono bg-white dark:bg-slate-800"
              />
              <button
                onClick={() => removeEntry(idx)}
                className="text-red-500 hover:text-red-700 text-xs px-2 py-1 border border-red-200 rounded cursor-pointer"
              >
                Hapus
              </button>
            </div>
          ))}
        </div>
        {entries.length < 3 && (
          <button onClick={addEntry} className="text-blue-600 text-sm hover:underline mb-3 cursor-pointer">
            + Tambah Slot
          </button>
        )}
        <p className="text-xs text-slate-400 mb-3">
          Maksimal 3 slot. Waktu di luar 09:00–15:00 WIB otomatis diklem.
        </p>
        <Button onClick={save} disabled={saving} size="sm">
          {savedFlash ? "Tersimpan!" : saving ? "Menyimpan..." : "Simpan Jadwal"}
        </Button>
      </div>

      {/* Manual trigger */}
      <div>
        <h4 className="text-sm font-medium mb-2">Manual</h4>
        <p className="text-xs text-slate-400 mb-2">
          Memicu satu burst analisis kejernihan sekarang (maks 5 foto; hanya foto terakhir yang disimpan ke galeri sebagai bukti).
        </p>
        <Button onClick={triggerNow} disabled={triggering} size="sm" variant="outline">
          {triggeredFlash ? "Terpicu!" : triggering ? "Memicu..." : "Inferensi Sekarang"}
        </Button>
      </div>
    </div>
  );
}
