"use client";

// Pemilih siklus + badge mode + tombol tutup siklus, di header halaman analitik.

import { useState } from "react";
import { Badge, Button } from "@/components/ui";
import { api } from "@/lib/api";
import type { CycleDto } from "@/types/fcr";
import { format, parseISO } from "date-fns";

export function CycleHeader({
  cycles,
  selectedId,
  onSelect,
  onClosed,
}: {
  cycles: CycleDto[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onClosed: () => void;
}) {
  const [closing, setClosing] = useState(false);
  const selected = cycles.find((c) => c.id === selectedId) ?? null;

  async function handleClose() {
    if (!selected || closing) return;
    if (!window.confirm(`Tutup siklus "${selected.name}"? Tindakan ini tidak bisa dibatalkan.`)) return;
    setClosing(true);
    try {
      await api.cycles.close(selected.id);
      onClosed();
    } catch {
      // silent — banner error ditangani di level fetch siklus oleh pemanggil onClosed
    } finally {
      setClosing(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <select
        value={selectedId ?? ""}
        onChange={(e) => onSelect(e.target.value)}
        disabled={cycles.length === 0}
        className="border rounded-lg px-3 py-2 text-sm bg-white dark:bg-slate-800 dark:border-slate-600 min-w-[220px]"
      >
        {cycles.length === 0 && <option value="">Belum ada siklus</option>}
        {cycles.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name} — {format(parseISO(c.startedAt), "dd/MM/yyyy")}{c.endedAt ? " (selesai)" : ""}
          </option>
        ))}
      </select>

      {selected && (
        <Badge variant={selected.mode === "adaptive" ? "primary" : "default"}>
          {selected.mode === "adaptive" ? "Adaptif" : "Baseline"}
        </Badge>
      )}
      {selected?.endedAt && <Badge variant="default">Ditutup</Badge>}

      {selected && !selected.endedAt && (
        <Button variant="outline" size="sm" onClick={handleClose} disabled={closing} className="ml-auto">
          {closing ? "Menutup..." : "Tutup Siklus"}
        </Button>
      )}
    </div>
  );
}
