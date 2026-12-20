"use client";

import { useState, useEffect } from "react";
import { Button } from "@/components/ui";
import { api } from "@/lib/api";
import { ArrowDownToLine, ArrowUpFromLine, Cpu, ArrowDownUp, RefreshCw, AlertTriangle } from "lucide-react";
import type { OperationMode } from "./shared";

// ─── VALVE CONTROL ───────────────────────────────────────────────────────────

type ConfirmType = "isi" | "kuras" | "sifon" | "auto-drain" | null;

const DRAIN_PHASE: Record<string, { label: string; className: string }> = {
  IDLE:     { label: "Siap",                 className: "bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300" },
  DRAINING: { label: "Menguras...",          className: "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300 animate-pulse" },
  FILLING:  { label: "Mengisi...",           className: "bg-cyan-100 text-cyan-700 dark:bg-cyan-900/40 dark:text-cyan-300 animate-pulse" },
  ABORTED:  { label: "Dibatalkan (Timeout)", className: "bg-red-200 text-red-800 dark:bg-red-900/60 dark:text-red-200" },
};

export function ValveControl({
  nodeId,
  firmwareMode,
  valveIsiStatus,
  valveKurasStatus,
  drainSeq,
  waterLevelValid,
}: {
  nodeId: string;
  firmwareMode: OperationMode;
  valveIsiStatus?: boolean | null;
  valveKurasStatus?: boolean | null;
  drainSeq?: string | null;
  waterLevelValid?: boolean | null;
}) {
  const [localOpMode, setLocalOpMode] = useState<OperationMode>(firmwareMode);
  const [loadingMode, setLoadingMode] = useState(false);
  const [loadingValve, setLoadingValve] = useState<"isi" | "kuras" | "sifon" | null>(null);
  const [loadingAutoDrain, setLoadingAutoDrain] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmType>(null);

  const isSifonActive = valveIsiStatus === true && valveKurasStatus === true;
  const seq = drainSeq ?? "IDLE";
  const sequenceActive = seq === "DRAINING" || seq === "FILLING";
  const phase = DRAIN_PHASE[seq] ?? DRAIN_PHASE.IDLE;

  useEffect(() => {
    setLocalOpMode(firmwareMode);
  }, [firmwareMode]);

  async function toggleMode(next: OperationMode) {
    setLoadingMode(true);
    try {
      await api.control.mode(nodeId, next);
      setLocalOpMode(next);
    } finally {
      setLoadingMode(false);
    }
  }

  async function openValve(type: "isi" | "kuras") {
    setLoadingValve(type);
    try {
      await api.control.valve(nodeId, type === "isi", type === "kuras");
      setConfirm(null);
    } finally {
      setLoadingValve(null);
    }
  }

  async function openSifon() {
    setLoadingValve("sifon");
    try {
      await api.control.valve(nodeId, true, true);
      setConfirm(null);
    } finally {
      setLoadingValve(null);
    }
  }

  async function closeAllValves() {
    setLoadingValve("isi");
    try {
      await api.control.valve(nodeId, false, false);
    } finally {
      setLoadingValve(null);
    }
  }

  async function startAutoDrain() {
    setLoadingAutoDrain(true);
    try {
      await api.control.node1AutoDrain(true);
      setConfirm(null);
    } finally {
      setLoadingAutoDrain(false);
    }
  }

  async function cancelAutoDrain() {
    setLoadingAutoDrain(true);
    try {
      await api.control.node1AutoDrain(false);
    } finally {
      setLoadingAutoDrain(false);
    }
  }

  const isManual = localOpMode === "MANUAL";

  return (
    <div className="space-y-5">
      {/* Mode Toggle */}
      <div className="flex items-center gap-3">
        <Cpu className="h-4 w-4 text-slate-500" />
        <span className="text-sm font-medium text-slate-700 dark:text-slate-300">
          Mode Operasional
        </span>
        <div className="flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden ml-auto">
          {(["AUTO", "MANUAL"] as OperationMode[]).map((m) => (
            <button
              key={m}
              disabled={loadingMode || localOpMode === m}
              onClick={() => toggleMode(m)}
              className={`px-4 py-1.5 text-sm font-medium transition-colors cursor-pointer ${
                localOpMode === m
                  ? "bg-blue-600 text-white"
                  : "bg-white dark:bg-slate-800 text-white hover:bg-slate-50 dark:hover:bg-slate-700"
              } disabled:opacity-60`}
            >
              {m}
            </button>
          ))}
        </div>
      </div>
      <p className="text-xs text-slate-400 dark:text-slate-500 -mt-3">
        AUTO: Anda membuka valve, sistem menutupnya otomatis di batas level. MANUAL: buka dan tutup sepenuhnya oleh Anda. Di kedua mode, valve ditutup paksa bila tinggi air tidak bergerak selama 10 menit — indikasi sensor, aliran, atau valve bermasalah. Mengisi dengan laju kecil tidak terpengaruh selama level masih naik.
      </p>

      {/* Valve rows */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {/* Valve Pengisian */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-3">
          <div className="flex items-center gap-2">
            <ArrowDownToLine className="h-4 w-4 text-cyan-500" />
            <span className="font-medium text-sm">Valve Pengisian</span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Mengalirkan air masuk ke kolam
          </p>
          <div className="flex gap-2">
            <Button
              size="sm"
              disabled={loadingValve !== null}
              onClick={() => setConfirm("isi")}
              className="flex-1 bg-cyan-600 hover:bg-cyan-700 text-white"
            >
              Buka
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={loadingValve !== null}
              onClick={closeAllValves}
              className="flex-1 bg-slate-600"
            >
              Tutup
            </Button>
          </div>
        </div>

        {/* Valve Pengurasan */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-3">
          <div className="flex items-center gap-2">
            <ArrowUpFromLine className="h-4 w-4 text-red-500" />
            <span className="font-medium text-sm">Valve Pengurasan</span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Membuang air keluar dari kolam
          </p>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="destructive"
              disabled={loadingValve !== null}
              onClick={() => setConfirm("kuras")}
              className="flex-1"
            >
              Buka
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={loadingValve !== null}
              onClick={closeAllValves}
              className="flex-1 bg-slate-600"
            >
              Tutup
            </Button>
          </div>
        </div>
      </div>

      {/* Sifon Card */}
      <div className={`rounded-xl border p-4 space-y-3 ${
        isSifonActive
          ? "border-amber-400 bg-amber-50 dark:bg-amber-900/20"
          : "border-slate-200 dark:border-slate-700"
      }`}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ArrowDownUp className="h-4 w-4 text-amber-500" />
            <span className="font-medium text-sm">Mode Sifon</span>
          </div>
          {isSifonActive && (
            <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-200 text-amber-800 dark:bg-amber-700 dark:text-amber-100">
              SIFON AKTIF
            </span>
          )}
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Buka pengurasan dan pengisian bersamaan. Air baru masuk sementara air lama keluar —
          suhu kolam tetap stabil selama penggantian air.
        </p>
        <div className="flex gap-2">
          <Button
            size="sm"
            disabled={loadingValve !== null}
            onClick={() => setConfirm("sifon")}
            className="flex-1 bg-amber-500 hover:bg-amber-600 text-white"
          >
            Aktifkan Sifon
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={loadingValve !== null}
            onClick={closeAllValves}
            className="flex-1 bg-slate-600"
          >
            Tutup Semua
          </Button>
        </div>
      </div>

      {isManual ? (
        <p className="text-xs text-amber-600 dark:text-amber-400">
          Mode MANUAL: tidak ada penutupan otomatis. Tutup valve secara manual setelah selesai.
        </p>
      ) : (
        <p className="text-xs text-slate-400 dark:text-slate-500">
          Mode AUTO: valve akan tertutup otomatis saat mencapai batas level air.
        </p>
      )}

      {/* Pengurasan Otomatis */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <RefreshCw className="h-4 w-4 text-blue-500" />
            <span className="font-medium text-sm">Pengurasan Otomatis</span>
          </div>
          <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${phase.className}`}>
            {phase.label}
          </span>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Menguras kolam hingga batas bawah, lalu mengisi kembali hingga batas atas — otomatis, satu siklus.
        </p>

        {waterLevelValid === false && (
          <div className="flex items-start gap-2 rounded-lg bg-amber-50 dark:bg-amber-900/30 p-3">
            <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
            <span className="text-xs text-amber-700 dark:text-amber-300">
              Sensor tinggi air tidak terbaca — siklus memakai timer.
            </span>
          </div>
        )}

        {seq === "ABORTED" && (
          <div className="flex items-start gap-2 rounded-lg bg-red-50 dark:bg-red-900/30 p-3">
            <AlertTriangle className="h-4 w-4 text-red-600 dark:text-red-400 mt-0.5 shrink-0" />
            <span className="text-xs text-red-700 dark:text-red-300">
              Siklus berhenti karena timeout tercapai sebelum batas level air terpenuhi. Periksa kondisi valve, sensor, dan level air kolam, lalu tutup valve secara manual bila masih terbuka sebelum memulai ulang.
            </span>
          </div>
        )}

        {sequenceActive ? (
          <Button
            size="sm"
            variant="destructive"
            disabled={loadingAutoDrain}
            onClick={cancelAutoDrain}
            className="w-full"
          >
            {loadingAutoDrain ? "Membatalkan..." : "Batalkan Pengurasan Otomatis"}
          </Button>
        ) : (
          <>
            <Button
              size="sm"
              disabled={isManual || loadingAutoDrain}
              onClick={() => setConfirm("auto-drain")}
              className="w-full bg-blue-600 hover:bg-blue-700 text-white"
            >
              Mulai Pengurasan Otomatis
            </Button>
            {isManual && (
              <p className="text-xs text-amber-600 dark:text-amber-400">
                Tombol nonaktif di mode MANUAL — aktifkan mode AUTO terlebih dahulu untuk memulai pengurasan otomatis.
              </p>
            )}
          </>
        )}
      </div>

      {/* Confirm Dialog */}
      {confirm && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center">
          <div className="bg-white dark:bg-slate-800 rounded-xl p-6 max-w-sm w-full mx-4 shadow-xl">
            <p className="font-semibold mb-1">
              {confirm === "sifon"
                ? "Aktifkan Mode Sifon?"
                : confirm === "auto-drain"
                ? "Mulai Pengurasan Otomatis?"
                : `Konfirmasi Buka Valve ${confirm === "isi" ? "Pengisian" : "Pengurasan"}`}
            </p>
            <p className="text-sm text-slate-500 mb-4">
              {confirm === "isi"
                ? "Air akan dialirkan masuk ke kolam."
                : confirm === "kuras"
                ? "Air akan dibuang keluar dari kolam. Pastikan kondisi kolam aman."
                : confirm === "auto-drain"
                ? "Kolam akan dikuras hingga batas bawah, lalu diisi kembali hingga batas atas secara otomatis. Anda bisa membatalkan siklus kapan saja."
                : "Kedua katup (pengisian + pengurasan) akan dibuka bersamaan. Pastikan suplai air tersedia dan saluran buang tidak tersumbat."}
            </p>
            <div className="flex gap-2 justify-end">
              <Button variant="outline" onClick={() => setConfirm(null)}>
                Batal
              </Button>
              <Button
                variant={confirm === "kuras" ? "destructive" : "primary"}
                onClick={() => confirm === "sifon" ? openSifon() : confirm === "auto-drain" ? startAutoDrain() : openValve(confirm)}
                disabled={loadingValve !== null || loadingAutoDrain}
                className={
                  confirm === "isi"
                    ? "bg-cyan-600 hover:bg-cyan-700 border-cyan-600"
                    : confirm === "sifon"
                    ? "bg-amber-500 hover:bg-amber-600 border-amber-500"
                    : confirm === "auto-drain"
                    ? "bg-blue-600 hover:bg-blue-700 border-blue-600"
                    : ""
                }
              >
                {confirm === "auto-drain"
                  ? (loadingAutoDrain ? "Mengirim..." : "Ya, Mulai")
                  : loadingValve ? "Mengirim..." : confirm === "sifon" ? "Ya, Aktifkan Sifon" : "Ya, Buka Valve"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
