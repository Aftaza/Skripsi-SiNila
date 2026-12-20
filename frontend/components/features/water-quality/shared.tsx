"use client";

import React from "react";
import { Card } from "@/components/ui";
import { cn } from "@/lib/utils";

// ─── TAB BUTTON ──────────────────────────────────────────────────────────────

export function TabButton({
  active, onClick, children,
}: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "relative px-5 py-2.5 text-sm font-medium transition-all rounded-lg cursor-pointer",
        active
          ? "bg-primary-600 text-white shadow-sm"
          : "text-text-muted dark:text-slate-400 hover:text-text-primary dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
      )}
    >
      {children}
    </button>
  );
}

// ─── STATUS KOLAM MAPPING ────────────────────────────────────────────────────

export const STATUS_KOLAM_MAP: Record<string, { label: string; className: string }> = {
  NORMAL:       { label: "Normal",         className: "bg-green-100 text-green-700" },
  WASPADA:      { label: "Waspada",        className: "bg-yellow-100 text-yellow-700" },
  DRAIN_PENDING:{ label: "Drain Tertunda", className: "bg-red-100 text-red-700" },
};
export const FALLBACK_STATUS = { label: "–", className: "bg-slate-100 text-slate-500" };

// ─── BOX TEMPERATURE GAUGE ───────────────────────────────────────────────────

export function BoxTemperatureGauge({ value }: { value: number | null }) {
  if (value === null)
    return (
      <Card className="p-4">
        <p className="text-xs text-slate-500 mb-1">Suhu Box</p>
        <span className="text-2xl font-mono text-slate-400">–</span>
      </Card>
    );
  return (
    <Card className="p-4">
      <p className="text-xs text-slate-500 mb-1">Suhu Box</p>
      <p className={`text-2xl font-mono font-bold ${value > 50 ? "text-red-500" : ""}`}>
        {value.toFixed(1)}°C
      </p>
    </Card>
  );
}

// ─── SHARED TYPES ────────────────────────────────────────────────────────────

export type OperationMode = "AUTO" | "MANUAL";
