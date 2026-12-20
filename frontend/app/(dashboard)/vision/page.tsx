"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { PageHeader } from "@/components/layout/page-header";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Badge,
  Button,
} from "@/components/ui";
import { useSensorStore } from "@/stores/sensor-store";
import { useSnapshotStore } from "@/stores/snapshot-store";
import { formatConfidence, formatTime } from "@/lib/format";
import { api } from "@/lib/api";
import type { InferenceSettings, InferenceLogEntry, SnapshotInference } from "@/lib/api";
import type { Snapshot } from "@/types/snapshot";
import {
  Camera,
  Fish,
  Aperture,
  ImageIcon,
  Database,
  Radio,
  Thermometer,
  Droplets,
  Zap,
  Download,
} from "lucide-react";
import { format } from "date-fns";
import { cn, uploadsUrl } from "@/lib/utils";

// ─── CONSTANTS ───────────────────────────────────────────────────────────────

const APPETITE_LABEL: Record<string, { label: string; color: string }> = {
  TINGGI: { label: "Tinggi", color: "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400" },
  SEDANG: { label: "Sedang", color: "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400" },
  RENDAH: { label: "Rendah", color: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400" },
};

type SnapshotStep = "idle" | "led" | "capture" | "upload" | "done";
const STEPS: { key: SnapshotStep; label: string }[] = [
  { key: "led", label: "LED IR ON" },
  { key: "capture", label: "Capture" },
  { key: "upload", label: "Upload" },
  { key: "done", label: "Selesai" },
];

// ─── SHARED: SNAPSHOT PROGRESS ───────────────────────────────────────────────

function SnapshotProgress({ step }: { step: SnapshotStep }) {
  if (step === "idle") return null;
  const activeIdx = STEPS.findIndex((s) => s.key === step);
  return (
    <div className="flex items-center gap-1.5 p-3 bg-blue-50 dark:bg-blue-900/20 rounded-xl">
      {STEPS.map((s, i) => (
        <div key={s.key} className="flex items-center gap-1.5">
          <div
            className={cn(
              "w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0",
              i <= activeIdx
                ? "bg-blue-500 text-white"
                : "bg-slate-200 dark:bg-slate-700 text-slate-400"
            )}
          >
            {i + 1}
          </div>
          <span
            className={cn(
              "text-xs hidden sm:inline",
              i <= activeIdx
                ? "text-blue-700 dark:text-blue-300 font-medium"
                : "text-slate-400"
            )}
          >
            {s.label}
          </span>
          {i < STEPS.length - 1 && (
            <div
              className={cn(
                "w-4 h-px shrink-0",
                i < activeIdx ? "bg-blue-400" : "bg-slate-200 dark:bg-slate-700"
              )}
            />
          )}
        </div>
      ))}
    </div>
  );
}

// ─── SHARED: SNAPSHOT MODAL ──────────────────────────────────────────────────

function pBersihOf(metrics: Record<string, unknown> | null): number | null {
  const v = metrics?.pBersih;
  return typeof v === "number" ? v : null;
}

function positiveCellCount(metrics: Record<string, unknown> | null): number | null {
  const cells = metrics?.cells;
  if (!Array.isArray(cells)) return null;
  return cells.filter((c) => typeof c === "number" && c >= 0.8).length;
}

function SnapshotModal({ snap, onClose }: { snap: Snapshot; onClose: () => void }) {
  const [inference, setInference] = useState<SnapshotInference | null>(null);
  const [infLoading, setInfLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setInfLoading(true);
    api.snapshots.getInference(snap.filename)
      .then((res) => { if (!cancelled) setInference(res.data); })
      .catch(() => { if (!cancelled) setInference(null); })
      .finally(() => { if (!cancelled) setInfLoading(false); });
    return () => { cancelled = true; };
  }, [snap.filename]);

  return (
    <div
      className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-slate-800 rounded-2xl max-w-2xl w-full p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={uploadsUrl(snap.url)}
          alt={snap.filename}
          className="w-full rounded-xl mb-4 object-cover max-h-80"
        />
        <div className="grid grid-cols-2 gap-3 text-sm mb-4">
          <div>
            <p className="text-xs text-slate-400 mb-0.5">Waktu</p>
            <p className="font-medium">{new Date(snap.uploadedAt).toLocaleString("id-ID")}</p>
          </div>
          <div>
            <p className="text-xs text-slate-400 mb-0.5">Mode</p>
            <Badge className="text-xs bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300">
              {snap.mode}
            </Badge>
          </div>
          {snap.phValue != null && (
            <div>
              <p className="text-xs text-slate-400 mb-0.5">pH (Node 1)</p>
              <p className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                {snap.phValue.toFixed(2)}
              </p>
            </div>
          )}
          {snap.temperatureValue != null && (
            <div>
              <p className="text-xs text-slate-400 mb-0.5">Suhu (Node 1)</p>
              <p className="font-mono font-semibold text-orange-600 dark:text-orange-400">
                {snap.temperatureValue.toFixed(1)} °C
              </p>
            </div>
          )}
        </div>

        {/* ── Inferensi Model (Phase 5) ── */}
        <div className="mb-4">
          <p className="text-xs text-slate-400 mb-1.5">Inferensi Model</p>
          {infLoading ? (
            <p className="text-xs text-slate-400">Memuat...</p>
          ) : !inference?.clarity && !inference?.leftover ? (
            <p className="text-xs text-slate-400">Tidak ada data inferensi</p>
          ) : (
            <div className="space-y-2">
              {inference?.clarity && (
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-500 w-24 shrink-0">Kejernihan</span>
                  {inference.clarity.metrics?.reason_night ? (
                    <span className="text-xs text-slate-400">Dilewati (malam)</span>
                  ) : inference.clarity.metrics?.reason_splash ? (
                    <span className="text-xs text-slate-400">Dilewati (splash)</span>
                  ) : (
                    <>
                      <Badge
                        className={
                          inference.clarity.status === "BERSIH"
                            ? "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400"
                            : "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400"
                        }
                      >
                        {inference.clarity.status}
                      </Badge>
                      {pBersihOf(inference.clarity.metrics) != null && (
                        <span className="font-mono text-xs text-slate-500">
                          pBersih {pBersihOf(inference.clarity.metrics)!.toFixed(2)}
                        </span>
                      )}
                    </>
                  )}
                </div>
              )}
              {inference?.leftover && (
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-500 w-24 shrink-0">Sisa Pakan</span>
                  {inference.leftover.detected ? (
                    <>
                      <Badge className="bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400">
                        ADA SISA
                      </Badge>
                      <span className="font-mono text-xs text-slate-500">
                        {inference.leftover.coveragePercent.toFixed(1)}%
                        {positiveCellCount(inference.leftover.metrics) != null &&
                          ` · ${positiveCellCount(inference.leftover.metrics)} sel`}
                      </span>
                    </>
                  ) : (
                    <Badge className="bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400">
                      BERSIH
                    </Badge>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex gap-2">
          <a href={uploadsUrl(snap.url)} download={snap.filename} target="_blank" rel="noreferrer">
            <Button variant="outline" size="sm">Unduh JPEG</Button>
          </a>
          <Button variant="outline" size="sm" onClick={onClose}>Tutup</Button>
        </div>
      </div>
    </div>
  );
}

// ─── TAB: LIVE INFERENCE ─────────────────────────────────────────────────────

function LiveTab() {
  const appetite = useSensorStore((s) => s.appetite);
  const leftover = useSensorStore((s) => s.leftover);
  const latestSnapshot = useSnapshotStore((s) => s.latest);

  const [step, setStep] = useState<SnapshotStep>("idle");
  const prevLatestRef = useRef(latestSnapshot);
  const [burstLoading, setBurstLoading] = useState(false);
  const [burstError, setBurstError] = useState<string | null>(null);

  useEffect(() => {
    if (latestSnapshot !== prevLatestRef.current && step === "upload") {
      prevLatestRef.current = latestSnapshot;
      setTimeout(() => {
        setStep("done");
        setTimeout(() => setStep("idle"), 2000);
      }, 0);
    }
  }, [latestSnapshot, step]);

  async function handleSnapshot() {
    setStep("led");
    try {
      await api.control.requestSnapshot("node3");
      setTimeout(() => setStep("capture"), 500);
      setTimeout(() => setStep("upload"), 1500);
    } catch {
      setStep("idle");
    }
  }

  async function handleTestBurst() {
    if (burstLoading) return;
    setBurstError(null);
    setBurstLoading(true);
    try {
      await api.control.testCvBurst();
    } catch (err) {
      setBurstError(err instanceof Error ? err.message : "Gagal memicu burst");
    }
    setTimeout(() => setBurstLoading(false), 3000);
  }

  const appetiteCfg = appetite
    ? (APPETITE_LABEL[appetite.score] ?? APPETITE_LABEL.SEDANG)
    : null;

  return (
    <div className="space-y-4">
      {step !== "idle" && (
        <div className="mb-4">
          <SnapshotProgress step={step} />
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Appetite status */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="flex items-center gap-2 text-base">
                <Fish className="h-4 w-4 text-text-muted" />
                Nafsu Makan
              </CardTitle>
              <Button size="sm" variant="outline" onClick={handleTestBurst} disabled={burstLoading}>
                <Fish className="h-3.5 w-3.5" />
                {burstLoading ? "Memicu burst..." : "Test Inferensi Ikan"}
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {burstError && <p className="text-xs text-red-500 mb-2">{burstError}</p>}
            {appetiteCfg ? (
              <div className="rounded-xl p-5 text-center bg-slate-50 dark:bg-slate-800/60">
                <p className={cn("text-3xl font-bold mb-1", appetiteCfg.color)}>
                  {appetiteCfg.label}
                </p>
                <p className="text-sm text-text-muted">
                  Kepercayaan:{" "}
                  <span className="font-mono font-medium">
                    {formatConfidence(appetite!.confidence)}
                  </span>
                </p>
                <p className="text-xs text-text-muted mt-1">
                  {formatTime(appetite!.recordedAt)}
                </p>
                <div className="flex items-center justify-center gap-1 mt-2">
                  <Database className="h-3 w-3 text-slate-400" />
                  <span className="text-xs text-slate-400">Data Collection — skor hardcoded</span>
                </div>
              </div>
            ) : (
              <div className="rounded-xl p-5 text-center bg-slate-50 dark:bg-slate-800/60">
                <Fish className="h-8 w-8 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
                <p className="text-sm text-text-muted">Menunggu data inferensi...</p>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Latest snapshot */}
        <Card className="lg:col-span-2">
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="flex items-center gap-2 text-base">
                <Aperture className="h-4 w-4 text-text-muted" />
                Snapshot Terbaru
              </CardTitle>
              <Button size="sm" onClick={handleSnapshot} disabled={step !== "idle"}>
                <Camera className="h-3.5 w-3.5" />
                Snapshot
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {latestSnapshot ? (
              <div className="space-y-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={uploadsUrl(latestSnapshot.url)}
                  alt={latestSnapshot.filename}
                  className="w-full rounded-xl object-cover max-h-64"
                />
                <p className="text-xs text-slate-500">
                  {new Date(latestSnapshot.uploadedAt).toLocaleString("id-ID")}
                  &nbsp;|&nbsp;{latestSnapshot.mode}
                </p>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 border-2 border-dashed border-slate-300 dark:border-slate-600 p-12">
                <ImageIcon className="h-10 w-10 text-slate-400 dark:text-slate-500 mb-3" />
                <p className="text-sm text-text-muted text-center">Belum ada snapshot</p>
                <p className="text-xs text-text-muted mt-1 text-center">
                  Klik &ldquo;Snapshot&rdquo; untuk mengambil frame dari ESP32-CAM
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Leftover */}
      {leftover && (
        <Card>
          <CardContent className="pt-4 pb-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs text-slate-500 mb-1.5">Deteksi Sisa Pakan</p>
                <div className="flex items-center gap-2">
                  {leftover.detected ? (
                    <Badge className="bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400">
                      ADA SISA — {leftover.coveragePercent.toFixed(1)}%
                    </Badge>
                  ) : (
                    <Badge className="bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400">
                      BERSIH
                    </Badge>
                  )}
                  <span className="flex items-center gap-1 text-xs text-slate-400">
                    <Database className="h-3 w-3" />
                    Data Collection
                  </span>
                </div>
              </div>
              <p className="text-xs text-slate-400">
                {new Date(leftover.recordedAt).toLocaleString("id-ID")}
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Inference log — gabungan tiga model */}
      <InferenceLogTable />
    </div>
  );
}

// ─── COMBINED INFERENCE LOG ──────────────────────────────────────────────────

const INFERENCE_KIND: Record<string, { label: string; className: string }> = {
  appetite: { label: "Nafsu Makan", className: "bg-cyan-100 text-cyan-700 dark:bg-cyan-900/30 dark:text-cyan-400" },
  clarity:  { label: "Kejernihan",  className: "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400" },
  leftover: { label: "Sisa Pakan",  className: "bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400" },
};

const RESULT_STYLE: Record<string, string> = {
  TINGGI:   "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400",
  SEDANG:   "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400",
  RENDAH:   "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400",
  BERSIH:   "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400",
  KERUH:    "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400",
  ADA_SISA: "bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400",
};

// Tiga model memakai besaran BERBEDA — coverage_percent adalah persentase luas area,
// bukan probabilitas. Satuannya ikut ditampilkan supaya tidak tertukar saat dibaca.
function formatInferenceValue(entry: InferenceLogEntry): string {
  if (entry.value == null) return "--";
  if (entry.unit === "coverage_percent") return `${entry.value.toFixed(1)}% area`;
  if (entry.unit === "p_bersih") return `p ${entry.value.toFixed(2)}`;
  return `conf ${entry.value.toFixed(2)}`;
}

function InferenceLogTable() {
  const [rows, setRows] = useState<InferenceLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Sumber tabel ini DB, bukan store — supaya riwayat tetap ada setelah refresh.
  // Store dipakai sekadar pemicu refetch saat hasil live baru masuk.
  const appetite = useSensorStore((s) => s.appetite);
  const leftover = useSensorStore((s) => s.leftover);

  useEffect(() => {
    let cancelled = false;
    api.telemetry
      .getInferenceLog({ page: 1, limit: 30 })
      .then((res) => { if (!cancelled) { setRows(res.data); setError(null); } })
      .catch((e) => { if (!cancelled) setError(e instanceof Error ? e.message : "Gagal memuat log inferensi"); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [appetite, leftover]);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Log Inferensi</CardTitle>
      </CardHeader>
      <CardContent>
        {loading ? (
          <p className="text-sm text-text-muted text-center py-8">Memuat...</p>
        ) : error ? (
          <p className="text-sm text-red-500 text-center py-8">{error}</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-text-muted text-center py-8">Belum ada data inferensi</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border dark:border-slate-700">
                  {["Waktu", "Jenis", "Hasil", "Nilai", "Sumber"].map((h) => (
                    <th key={h} className="text-left py-2 px-3 text-xs font-medium text-text-muted uppercase">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((entry) => {
                  const kind = INFERENCE_KIND[entry.kind];
                  return (
                    <tr
                      key={entry.id}
                      className="border-b border-border/50 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                    >
                      <td className="py-2.5 px-3 font-mono text-xs text-text-secondary dark:text-slate-300">
                        {formatTime(entry.recordedAt)}
                      </td>
                      <td className="py-2.5 px-3">
                        <Badge className={kind.className}>{kind.label}</Badge>
                      </td>
                      <td className="py-2.5 px-3">
                        <Badge className={RESULT_STYLE[entry.result] ?? "bg-slate-100 text-slate-600"}>
                          {entry.result.replace("_", " ")}
                        </Badge>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-xs">{formatInferenceValue(entry)}</td>
                      <td className="py-2.5 px-3 text-xs text-slate-500">
                        {entry.source === "edge" ? "Edge (ESP32)" : "Backend (ONNX)"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ─── TAB: DATA COLLECTION ────────────────────────────────────────────────────

// Kirim batas hari LOKAL sebagai ISO UTC — uploadedAt disimpan UTC di server.
const dayStartIso = (d: string) => new Date(`${d}T00:00:00`).toISOString();
const dayEndIso = (d: string) => new Date(`${d}T23:59:59.999`).toISOString();

function CollectionTab() {
  const snapshots = useSnapshotStore((s) => s.snapshots);
  const setSnapshots = useSnapshotStore((s) => s.setSnapshots);
  const collectionProgress = useSnapshotStore((s) => s.collectionProgress);
  const setCollectionProgress = useSnapshotStore((s) => s.setCollectionProgress);

  const [targetCount, setTargetCount] = useState(10);
  const [intervalSec, setIntervalSec] = useState(5);
  const [isCollecting, setIsCollecting] = useState(false);
  const [collectError, setCollectError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Snapshot | null>(null);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [loadError, setLoadError] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const ITEMS_PER_PAGE = 20;

  // Filter tanggal dijalankan SERVER-side. Server meng-cap `limit` per-request
  // (100 di backend lama, 500 di baru) — ambil per halaman sampai meta.total
  // tercapai supaya galeri memuat SEMUA foto, berapa pun jumlahnya.
  const loadSnapshots = useCallback(async () => {
    const dateParams = {
      startDate: startDate ? dayStartIso(startDate) : undefined,
      endDate: endDate ? dayEndIso(endDate) : undefined,
    };
    try {
      const all: Snapshot[] = [];
      // ponytail: pagar 200 halaman (≥20k foto) agar loop tak liar bila meta.total rusak
      for (let page = 1; page <= 200; page++) {
        const res = await api.snapshots.getAll({ ...dateParams, limit: 500, page });
        all.push(...res.data);
        if (res.data.length === 0 || all.length >= res.meta.total) break;
      }
      setSnapshots(all);
      setLoadError(false);
    } catch {
      setLoadError(true);
    }
  }, [startDate, endDate, setSnapshots]);

  useEffect(() => {
    loadSnapshots();
  }, [loadSnapshots]);

  // Auto-clear isCollecting when progress reaches target (store sets progress to null)
  useEffect(() => {
    if (isCollecting && collectionProgress === null) {
      setIsCollecting(false);
    }
  }, [collectionProgress, isCollecting]);

  // Progress via MQTT snapshot/ready hanya sampai saat koneksi WS aktif; pada
  // fallback polling (mis. https mixed-content memblokir ws://) tidak ada
  // sinyal sama sekali. Poll jumlah foto sesi sebagai sumber kebenaran —
  // aman berjalan berdampingan dengan increment dari WS.
  const activeSessionId = collectionProgress?.sessionId ?? null;
  useEffect(() => {
    if (!isCollecting || !activeSessionId) return;
    const timer = setInterval(async () => {
      try {
        const res = await api.snapshots.getAll({ sessionId: activeSessionId, limit: 1 });
        const cur = useSnapshotStore.getState().collectionProgress;
        if (!cur || cur.sessionId !== activeSessionId) return;
        const collected = res.meta.total;
        if (collected === cur.collected) return;
        loadSnapshots();
        setCollectionProgress(
          collected >= cur.target ? null : { ...cur, collected }
        );
      } catch {
        /* error transien — tick berikutnya mencoba lagi */
      }
    }, 4000);
    return () => clearInterval(timer);
  }, [isCollecting, activeSessionId, loadSnapshots, setCollectionProgress]);

  const handleStartCollection = useCallback(async () => {
    const sessionId = crypto.randomUUID();
    setCollectError(null);
    setIsCollecting(true);
    setCollectionProgress({ sessionId, target: targetCount, collected: 0 });
    try {
      await api.control.startDatasetCollection(targetCount, intervalSec * 1000, sessionId);
      // Backend drives the loop; progress arrives per-frame via sinila/node3/snapshot/ready
    } catch (err) {
      setIsCollecting(false);
      setCollectionProgress(null);
      setCollectError(err instanceof Error ? err.message : "Gagal memulai koleksi");
    }
  }, [targetCount, intervalSec, setCollectionProgress]);

  const handleStopCollection = useCallback(() => {
    setIsCollecting(false);
    setCollectionProgress(null);
    setCollectError(null);
    // TODO: send cancel signal to backend when endpoint is available
  }, [setCollectionProgress]);

  const hasDateFilter = Boolean(startDate || endDate);
  const totalPages = Math.max(1, Math.ceil(snapshots.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const paginated = snapshots.slice((safePage - 1) * ITEMS_PER_PAGE, safePage * ITEMS_PER_PAGE);

  // Estimate remaining seconds
  const remainingSec =
    collectionProgress != null
      ? (collectionProgress.target - collectionProgress.collected) * intervalSec
      : 0;

  const progressPct =
    collectionProgress != null && collectionProgress.target > 0
      ? Math.round((collectionProgress.collected / collectionProgress.target) * 100)
      : 0;

  return (
    <div className="space-y-4">
      {/* ── Collection settings card ── */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Database className="h-4 w-4 text-text-muted" />
            Pengaturan Koleksi Dataset
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-xs text-slate-500 leading-relaxed">
            Ambil foto batch dari ESP32-CAM beserta metadata pH &amp; Suhu dari Node 1.
            Data disimpan di server untuk pelatihan model AI.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Target count */}
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Jumlah Target Foto
              </label>
              <input
                type="number"
                min={1}
                max={100}
                value={targetCount}
                onChange={(e) => setTargetCount(Math.max(1, Math.min(100, Number(e.target.value))))}
                disabled={isCollecting}
                className="w-full text-sm border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 disabled:opacity-50 disabled:cursor-not-allowed"
              />
              <p className="text-xs text-slate-400 mt-0.5">min 1, maks 100</p>
            </div>

            {/* Interval */}
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Jeda Antar-Foto (detik)
              </label>
              <input
                type="number"
                min={2}
                max={30}
                value={intervalSec}
                onChange={(e) => setIntervalSec(Math.max(2, Math.min(30, Number(e.target.value))))}
                disabled={isCollecting}
                className="w-full text-sm border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 disabled:opacity-50 disabled:cursor-not-allowed"
              />
              <p className="text-xs text-slate-400 mt-0.5">min 2s, maks 30s</p>
            </div>
          </div>

          {/* IR LED note */}
          <div className="flex items-center gap-2 p-2.5 bg-yellow-50 dark:bg-yellow-900/20 rounded-lg">
            <Zap className="h-3.5 w-3.5 text-yellow-500 shrink-0" />
            <p className="text-xs text-yellow-700 dark:text-yellow-400">
              IR LED akan aktif sebentar setiap pengambilan foto
            </p>
          </div>

          {/* Error */}
          {collectError && (
            <p className="text-xs text-red-500">{collectError}</p>
          )}
          {loadError && (
            <p className="text-xs text-red-500">
              Gagal memuat galeri dari server — cek koneksi backend.
            </p>
          )}

          {/* Action buttons */}
          <div className="flex gap-2">
            <Button
              onClick={handleStartCollection}
              disabled={isCollecting}
              className="flex items-center gap-1.5"
            >
              <Camera className="h-4 w-4" />
              {isCollecting ? "Koleksi Berjalan..." : "Start Collection"}
            </Button>
            {isCollecting && (
              <Button
                variant="outline"
                onClick={handleStopCollection}
                className="flex items-center gap-1.5 text-red-600 border-red-300 hover:bg-red-50 dark:hover:bg-red-900/20"
              >
                Stop
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* ── Collection progress card ── */}
      {(isCollecting || collectionProgress !== null) && (
        <Card>
          <CardContent className="pt-5 pb-5 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold">Progress Koleksi</p>
              <span className="text-xs font-mono text-slate-500">
                {collectionProgress?.collected ?? 0} / {collectionProgress?.target ?? targetCount} foto
              </span>
            </div>

            {/* Progress bar */}
            <div className="w-full bg-slate-200 dark:bg-slate-700 rounded-full h-2.5 overflow-hidden">
              <div
                className="bg-blue-500 h-2.5 rounded-full transition-all duration-500"
                style={{ width: `${progressPct}%` }}
              />
            </div>

            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>{progressPct}% selesai</span>
              {remainingSec > 0 && (
                <span>
                  Estimasi tersisa: ~{remainingSec < 60
                    ? `${remainingSec}d`
                    : `${Math.ceil(remainingSec / 60)}m`}
                </span>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {/* ── Gallery ── */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <CardTitle className="text-base">
              Galeri Dataset
              <span className="ml-2 text-sm font-normal text-slate-400">
                ({snapshots.length} foto)
              </span>
            </CardTitle>
            <div className="flex items-center gap-2 flex-wrap">
              {/* Date range filter (server-side) */}
              <input
                type="date"
                value={startDate}
                max={endDate || undefined}
                aria-label="Dari tanggal"
                onChange={(e) => { setStartDate(e.target.value); setCurrentPage(1); }}
                className="text-xs border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300"
              />
              <span className="text-xs text-slate-400">s/d</span>
              <input
                type="date"
                value={endDate}
                min={startDate || undefined}
                aria-label="Sampai tanggal"
                onChange={(e) => { setEndDate(e.target.value); setCurrentPage(1); }}
                className="text-xs border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300"
              />
              {/* Download ZIP — mengikuti rentang tanggal yang aktif */}
              <a
                href={api.snapshots.downloadZip({
                  startDate: startDate ? dayStartIso(startDate) : undefined,
                  endDate: endDate ? dayEndIso(endDate) : undefined,
                })}
                download
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                <Download className="h-3.5 w-3.5" />
                Download ZIP
              </a>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {snapshots.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-14 text-center">
              <ImageIcon className="h-10 w-10 text-slate-300 dark:text-slate-600 mb-3" />
              <p className="text-sm text-slate-400">
                {hasDateFilter ? "Tidak ada foto pada rentang tanggal ini" : "Belum ada foto dataset"}
              </p>
              {!hasDateFilter && (
                <p className="text-xs text-slate-400 mt-1">
                  Klik &ldquo;Start Collection&rdquo; untuk memulai pengambilan dataset
                </p>
              )}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-3">
                {paginated.map((snap) => (
                  <button
                    key={snap.snapshotId}
                    onClick={() => setSelected(snap)}
                    className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 hover:ring-2 hover:ring-blue-500 text-left transition-all"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={uploadsUrl(snap.url)}
                      alt={snap.filename}
                      className="w-full h-28 object-cover bg-slate-100 dark:bg-slate-800"
                      loading="lazy"
                    />
                    <div className="p-2 bg-white dark:bg-slate-800/80">
                      <p className="text-xs font-mono text-slate-600 dark:text-slate-300 truncate">
                        {format(new Date(snap.uploadedAt), "dd/MM HH:mm:ss")}
                      </p>
                      <div className="flex items-center gap-2 mt-1 flex-wrap">
                        {snap.phValue != null && (
                          <span className="flex items-center gap-0.5 text-xs text-blue-600 dark:text-blue-400">
                            <Droplets className="h-3 w-3" />
                            {snap.phValue.toFixed(1)}
                          </span>
                        )}
                        {snap.temperatureValue != null && (
                          <span className="flex items-center gap-0.5 text-xs text-orange-600 dark:text-orange-400">
                            <Thermometer className="h-3 w-3" />
                            {snap.temperatureValue.toFixed(1)}°
                          </span>
                        )}
                      </div>
                      <Badge className="text-xs mt-1 bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-400">
                        {snap.mode}
                      </Badge>
                    </div>
                  </button>
                ))}
              </div>

              {/* Pagination controls */}
              {totalPages > 1 && (
                <div className="flex items-center justify-between pt-4 border-t border-slate-100 dark:border-slate-700">
                  <p className="text-xs text-slate-400">
                    Halaman {safePage} dari {totalPages} &middot; {snapshots.length} foto
                  </p>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => setCurrentPage(1)}
                      disabled={safePage === 1}
                      className="px-2 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
                    >
                      «
                    </button>
                    <button
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                      disabled={safePage === 1}
                      className="px-2.5 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
                    >
                      ‹
                    </button>
                    {Array.from({ length: totalPages }, (_, i) => i + 1)
                      .filter((p) => p === 1 || p === totalPages || Math.abs(p - safePage) <= 1)
                      .reduce<(number | "...")[]>((acc, p, idx, arr) => {
                        if (idx > 0 && (arr[idx - 1] as number) + 1 < p) acc.push("...");
                        acc.push(p);
                        return acc;
                      }, [])
                      .map((item, idx) =>
                        item === "..." ? (
                          <span key={`ellipsis-${idx}`} className="px-1 text-xs text-slate-400">…</span>
                        ) : (
                          <button
                            key={item}
                            onClick={() => setCurrentPage(item as number)}
                            className={cn(
                              "min-w-[28px] px-2 py-1 text-xs rounded-lg border transition-colors",
                              safePage === item
                                ? "bg-blue-500 text-white border-blue-500"
                                : "border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700"
                            )}
                          >
                            {item}
                          </button>
                        )
                      )}
                    <button
                      onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                      disabled={safePage === totalPages}
                      className="px-2.5 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
                    >
                      ›
                    </button>
                    <button
                      onClick={() => setCurrentPage(totalPages)}
                      disabled={safePage === totalPages}
                      className="px-2 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
                    >
                      »
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>

      {selected && (
        <SnapshotModal snap={selected} onClose={() => setSelected(null)} />
      )}
    </div>
  );
}

// ─── TAB: PAN/TILT KAMERA ────────────────────────────────────────────────────

const PANTILT_STORAGE_KEY = "sinila.pantilt";

function PanTiltTab() {
  const [pan, setPan] = useState(90);
  const [tilt, setTilt] = useState(90);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Restore the last commanded angles on mount. The firmware tracks position
  // open-loop (no feedback), so "actual" = last value we sent. Persisting it in
  // localStorage keeps the UI in sync across tab switches and page navigation
  // instead of snapping back to 90/90. Display-only — does NOT re-send a command.
  useEffect(() => {
    try {
      const saved = localStorage.getItem(PANTILT_STORAGE_KEY);
      if (!saved) return;
      const { pan: sp, tilt: st } = JSON.parse(saved);
      if (typeof sp === "number") setPan(sp);
      if (typeof st === "number") setTilt(st);
    } catch {
      /* ignore corrupt/unavailable storage */
    }
  }, []);

  const sendPanTilt = useCallback((p: number, t: number) => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      api.control.cameraPanTilt(p, t).catch(() => {});
    }, 200);
  }, []);

  // Single entry point: update UI state, persist, and dispatch the command.
  const commit = useCallback(
    (p: number, t: number) => {
      setPan(p);
      setTilt(t);
      try {
        localStorage.setItem(PANTILT_STORAGE_KEY, JSON.stringify({ pan: p, tilt: t }));
      } catch {
        /* ignore unavailable storage */
      }
      sendPanTilt(p, t);
    },
    [sendPanTilt]
  );

  function move(dPan: number, dTilt: number) {
    const p = Math.max(0, Math.min(180, pan + dPan));
    const t = Math.max(0, Math.min(180, tilt + dTilt));
    commit(p, t);
  }

  return (
    <Card className="p-4 max-w-sm mx-auto">
      <h3 className="font-semibold mb-2">Kontrol Pan/Tilt Kamera</h3>
      <p className="text-xs font-mono text-slate-500 mb-3">Pan: {pan}° | Tilt: {tilt}°</p>
      <div className="flex flex-col items-center gap-1 mb-4 w-fit mx-auto">
        <button onClick={() => move(0, 10)} className="px-4 py-2 border rounded hover:bg-slate-100" aria-label="Tilt atas">▲</button>
        <div className="flex gap-1">
          <button onClick={() => move(-10, 0)} className="px-4 py-2 border rounded hover:bg-slate-100" aria-label="Pan kiri">◄</button>
          <button onClick={() => commit(90, 90)}
            className="px-3 py-2 border rounded text-xs hover:bg-slate-100">Reset</button>
          <button onClick={() => move(10, 0)} className="px-4 py-2 border rounded hover:bg-slate-100" aria-label="Pan kanan">►</button>
        </div>
        <button onClick={() => move(0, -10)} className="px-4 py-2 border rounded hover:bg-slate-100" aria-label="Tilt bawah">▼</button>
      </div>
      <div className="space-y-2">
        <div>
          <label className="text-xs text-slate-500">Pan (0–180°)</label>
          <input type="range" min={0} max={180} value={pan}
            onChange={(e) => commit(+e.target.value, tilt)}
            className="w-full" />
        </div>
        <div>
          <label className="text-xs text-slate-500">Tilt (0–180°)</label>
          <input type="range" min={0} max={180} value={tilt}
            onChange={(e) => commit(pan, +e.target.value)}
            className="w-full" />
        </div>
      </div>
    </Card>
  );
}

// ─── SHARED: TOGGLE SWITCH (matches IR LED control visual) ──────────────────

function ToggleSwitch({
  checked,
  onClick,
  disabled,
  activeColor,
  ariaLabel,
}: {
  checked: boolean;
  onClick: () => void;
  disabled?: boolean;
  activeColor: string;
  ariaLabel: string;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none",
        checked ? activeColor : "bg-slate-300 dark:bg-slate-600",
        disabled && "opacity-50 cursor-not-allowed"
      )}
      aria-label={ariaLabel}
    >
      <span
        className={cn(
          "inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform",
          checked ? "translate-x-6" : "translate-x-1"
        )}
      />
    </button>
  );
}

// ─── PAGE ────────────────────────────────────────────────────────────────────

type VisionTab = "live" | "pantilt" | "collection";

export default function VisionPage() {
  const [tab, setTab] = useState<VisionTab>("live");
  const [irLedEnabled, setIrLedEnabled] = useState(true);
  const [irLedLoading, setIrLedLoading] = useState(false);
  const [inference, setInference] = useState<InferenceSettings | null>(null);
  const [inferenceLoading, setInferenceLoading] = useState<"clarity" | "leftover" | null>(null);

  useEffect(() => {
    api.inferenceSettings.get().then((res) => setInference(res.data)).catch(() => {});
  }, []);

  const handleToggleIrLed = useCallback(async () => {
    if (irLedLoading) return;
    const newValue = !irLedEnabled;
    setIrLedLoading(true);
    try {
      await api.control.irLed(newValue);
      setIrLedEnabled(newValue);
    } catch {
      // Revert on error — state stays unchanged
    } finally {
      setIrLedLoading(false);
    }
  }, [irLedEnabled, irLedLoading]);

  const handleToggleInference = useCallback(async (key: "clarity" | "leftover") => {
    if (!inference || inferenceLoading) return;
    const prevInference = inference;
    const newValue = !inference[key].enabled;
    setInferenceLoading(key);
    setInference({ ...inference, [key]: { ...inference[key], enabled: newValue } });
    try {
      const res = await api.inferenceSettings.update(
        key === "clarity" ? { clarityEnabled: newValue } : { leftoverEnabled: newValue }
      );
      setInference(res.data);
    } catch {
      setInference(prevInference); // revert
    } finally {
      setInferenceLoading(null);
    }
  }, [inference, inferenceLoading]);

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Vision & CCTV"
        description="Deteksi perilaku ikan dan manajemen snapshot"
      />

      {/* ── Control Bar: IR LED + Inference toggles ── */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 mb-4 p-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700">
        <div className="flex items-center gap-2">
          <Zap className={cn("h-4 w-4", irLedEnabled ? "text-yellow-500" : "text-slate-400")} />
          <span className="text-sm font-medium">IR LED</span>
          <span className={cn("text-xs", irLedEnabled ? "text-yellow-600 dark:text-yellow-400" : "text-slate-400")}>
            {irLedEnabled ? "Aktif saat snapshot" : "Nonaktif"}
          </span>
          <ToggleSwitch
            checked={irLedEnabled}
            onClick={handleToggleIrLed}
            disabled={irLedLoading}
            activeColor="bg-yellow-500"
            ariaLabel="Toggle IR LED"
          />
        </div>

        <div className="flex items-center gap-2">
          <Droplets className={cn("h-4 w-4", inference?.clarity.enabled ? "text-blue-500" : "text-slate-400")} />
          <span className="text-sm font-medium">Inferensi Kejernihan</span>
          <span className={cn(
            "text-xs",
            inference?.clarity.envEnabled === false
              ? "text-slate-400"
              : inference?.clarity.enabled ? "text-blue-600 dark:text-blue-400" : "text-slate-400"
          )}>
            {inference?.clarity.envEnabled === false
              ? "nonaktif di server"
              : inference?.clarity.enabled ? "Aktif" : "Nonaktif"}
          </span>
          <ToggleSwitch
            checked={inference?.clarity.enabled ?? false}
            onClick={() => handleToggleInference("clarity")}
            disabled={!inference || inferenceLoading === "clarity" || inference.clarity.envEnabled === false}
            activeColor="bg-blue-500"
            ariaLabel="Toggle Inferensi Kejernihan"
          />
        </div>

        <div className="flex items-center gap-2">
          <Fish className={cn("h-4 w-4", inference?.leftover.enabled ? "text-orange-500" : "text-slate-400")} />
          <span className="text-sm font-medium">Inferensi Sisa Pakan</span>
          <span className={cn(
            "text-xs",
            inference?.leftover.envEnabled === false
              ? "text-slate-400"
              : inference?.leftover.enabled ? "text-orange-600 dark:text-orange-400" : "text-slate-400"
          )}>
            {inference?.leftover.envEnabled === false
              ? "nonaktif di server"
              : inference?.leftover.enabled ? "Aktif" : "Nonaktif"}
          </span>
          <ToggleSwitch
            checked={inference?.leftover.enabled ?? false}
            onClick={() => handleToggleInference("leftover")}
            disabled={!inference || inferenceLoading === "leftover" || inference.leftover.envEnabled === false}
            activeColor="bg-orange-500"
            ariaLabel="Toggle Inferensi Sisa Pakan"
          />
        </div>
      </div>

      {/* ── Tab switcher ── */}
      <div className="flex gap-1 p-1 mb-6 bg-slate-100 dark:bg-slate-800 rounded-xl w-fit">
        <button
          onClick={() => setTab("live")}
          className={cn(
            "flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all",
            tab === "live"
              ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm"
              : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
          )}
        >
          <Radio className="h-4 w-4" />
          Live Inference
        </button>
        <button
          onClick={() => setTab("pantilt")}
          className={cn(
            "flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all",
            tab === "pantilt"
              ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm"
              : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
          )}
        >
          <Radio className="h-4 w-4" />
          Pan/Tilt Kamera
        </button>
        <button
          onClick={() => setTab("collection")}
          className={cn(
            "flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all",
            tab === "collection"
              ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm"
              : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
          )}
        >
          <Database className="h-4 w-4" />
          Data Collection
        </button>
      </div>

      {tab === "live" ? <LiveTab /> : tab === "pantilt" ? <PanTiltTab /> : <CollectionTab />}
    </div>
  );
}
