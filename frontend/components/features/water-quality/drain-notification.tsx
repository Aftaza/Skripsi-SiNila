"use client";

import { useState, useEffect } from "react";
import { Button } from "@/components/ui";
import { api } from "@/lib/api";
import { Droplet, Minus } from "lucide-react";
import type { DrainRecommendation } from "@/types/sensor";

// ─── DRAIN NOTIFICATION (Phase 6, minimize Phase 8) ─────────────────────────

const DRAIN_POLL_MS = 60_000;

export function DrainNotification({ onNavigateToKontrol }: { onNavigateToKontrol: () => void }) {
  const [rec, setRec] = useState<DrainRecommendation | null>(null);
  const [acking, setAcking] = useState<"drained" | "false_positive" | null>(null);
  const [minimized, setMinimized] = useState(false);

  useEffect(() => {
    let cancelled = false;
    function poll() {
      api.waterClarity.getDrainRecommendation()
        .then((res) => { if (!cancelled) setRec(res.data); })
        .catch(() => { /* backend belum ada / gagal — biarkan banner tersembunyi */ });
    }
    poll();
    const id = setInterval(poll, DRAIN_POLL_MS);
    return () => { cancelled = true; clearInterval(id); };
  }, []);

  async function ack(status: "drained" | "false_positive") {
    if (acking) return;
    setAcking(status);
    try {
      const res = await api.waterClarity.ackDrainRecommendation(status);
      setRec(res.data);
      if (status === "drained") onNavigateToKontrol();
    } catch {
      // biarkan banner tampil; user bisa coba lagi
    } finally {
      setAcking(null);
    }
  }

  if (!rec?.active) return null;

  if (minimized) {
    return (
      <button
        type="button"
        onClick={() => setMinimized(false)}
        aria-label="Pulihkan notifikasi rekomendasi kuras air"
        className="fixed bottom-6 right-6 z-50 w-14 h-14 rounded-full bg-amber-500 dark:bg-amber-600 text-white flex items-center justify-center shadow-xl animate-pulse"
      >
        <Droplet className="h-6 w-6" />
      </button>
    );
  }

  return (
    <div className="fixed bottom-6 right-6 z-50 max-w-sm rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-900 dark:border-amber-700 p-4 shadow-xl space-y-3 animate-fade-in">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Droplet className="h-4 w-4 text-amber-600 dark:text-amber-400" />
          <p className="text-sm font-semibold text-amber-800 dark:text-amber-200">Rekomendasi Kuras Air</p>
        </div>
        <button
          type="button"
          onClick={() => setMinimized(true)}
          aria-label="Kecilkan notifikasi rekomendasi kuras air"
          className="text-amber-600 dark:text-amber-400 hover:text-amber-800 dark:hover:text-amber-200"
        >
          <Minus className="h-4 w-4" />
        </button>
      </div>
      <p className="text-xs text-amber-700 dark:text-amber-300">
        Kejernihan air dominan KERUH hari ini ({rec.keruhCount} keruh vs {rec.bersihCount} bersih). Pertimbangkan menguras kolam.
      </p>
      <div className="flex gap-2">
        <Button size="sm" variant="destructive" disabled={acking !== null} onClick={() => ack("drained")} className="flex-1">
          {acking === "drained" ? "..." : "Kuras"}
        </Button>
        <Button size="sm" variant="outline" disabled={acking !== null} onClick={() => ack("false_positive")} className="flex-1">
          {acking === "false_positive" ? "..." : "False Positif"}
        </Button>
      </div>
    </div>
  );
}
