"use client";

import { useState, useEffect, useCallback } from "react";
import type React from "react";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent, CardHeader, CardTitle, Badge, Button, Skeleton } from "@/components/ui";
import { useSensorStore } from "@/stores/sensor-store";
import type { FeedingLog, FeedingSession, FeedingSettings, AppetiteBurst, AppetiteSweepResponse } from "@/types/sensor";
import { formatPercent, formatTime } from "@/lib/format";
import { api, type ScheduleEntry } from "@/lib/api";
import { isToday, format } from "date-fns";
import { AlertTriangle, Container, Info, Gauge, BrainCircuit, ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

// ─── TAB BUTTON (pola identik water-quality/page.tsx:23) ─────────────────────

function TabButton({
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

// NTP ALERT
function NtpAlert() {
  const ntpSynced = useSensorStore((s) => s.feeding?.ntpSynced);
  if (ntpSynced !== false) return null;
  return (
    <div className="flex items-start gap-3 rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 p-3 mb-4">
      <AlertTriangle className="h-4 w-4 text-amber-500 dark:text-amber-400 mt-0.5 shrink-0" />
      <div>
        <p className="text-sm font-medium text-amber-800 dark:text-amber-300">Node 2: NTP belum tersinkronisasi</p>
        <p className="text-xs text-amber-700 dark:text-amber-400 mt-0.5">
          Jadwal pakan tidak aktif. Periksa koneksi Node 2 dan tunggu sinkronisasi waktu selesai.
        </p>
      </div>
    </div>
  );
}

// STOP REASON BADGE MAP (F4 — appetite_low/leftover/max_cap/manual/error)
const STOP_REASON_LABEL: Record<string, { label: string; className: string }> = {
  appetite_low: { label: "Nafsu Rendah",   className: "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400" },
  leftover:     { label: "Sisa Pakan",     className: "bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400" },
  max_cap:      { label: "Batas Maksimum", className: "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400" },
  manual:       { label: "Manual",         className: "bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300" },
  error:        { label: "Error",          className: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400" },
};

// MODE SESI (Phase 10) — satu-satunya cara operator memverifikasi hari ini berjalan
// di mode yang benar sebelum hari itu terbuang (PLAN §4 WS-C butir 3).
const SESSION_MODE_LABEL: Record<'adaptive' | 'baseline', { label: string; className: string }> = {
  adaptive: { label: "Adaptif",  className: "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400" },
  baseline: { label: "Baseline", className: "bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300" },
};

// PEMICU DISPENSE — dari kolom feedEvent backend. 'unconfirmed' = perintah dikirim
// tapi node2 tidak pernah mengonfirmasi lewat kenaikan counter; ditandai merah supaya
// tidak terbaca sebagai pemberian pakan yang berhasil.
const FEED_TRIGGER_LABEL: Record<string, { label: string; className: string }> = {
  schedule:    { label: "Terjadwal",       className: "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400" },
  manual:      { label: "Manual",          className: "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400" },
  adaptive:    { label: "Adaptif",         className: "bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400" },
  unconfirmed: { label: "Tidak Terkonfirmasi", className: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400" },
};

// FEEDING CONTROLS — kondisi air + dua tombol: manual dosis tunggal (F3) & sesi adaptif (F4)
function FeedingControlsPanel({
  activeSession,
  onSessionChange,
}: {
  activeSession: FeedingSession | null;
  onSessionChange: () => void;
}) {
  const feeding = useSensorStore((s) => s.feeding);
  const wq = useSensorStore((s) => s.waterQuality);
  const [manualLoading, setManualLoading] = useState(false);
  const [manualSent, setManualSent] = useState(false);
  const [sessionLoading, setSessionLoading] = useState(false);

  if (!feeding)
    return <Card className="p-4"><p className="text-slate-400 text-sm">Menunggu data pakan...</p></Card>;

  async function handleManualFeed() {
    if (manualLoading) return;
    if (!window.confirm("Yakin ingin memberi pakan sekarang?")) return;
    setManualLoading(true);
    try {
      await api.control.feedingManual("node2");
      setManualSent(true);
      setTimeout(() => setManualSent(false), 3000);
    } catch (err) {
      // 409 dari backend bila sesi pakan sedang berjalan (F3-04)
      window.alert(err instanceof Error ? err.message : "Gagal mengirim pakan manual");
    } finally {
      setManualLoading(false);
    }
  }

  async function handleStartSession() {
    if (sessionLoading) return;
    setSessionLoading(true);
    try {
      await api.control.startFeedingSession("node2");
      onSessionChange();
    } catch {
      // silent — 409 bila sesi lain sudah aktif di backend
    } finally {
      setSessionLoading(false);
    }
  }

  async function handleStopSession() {
    if (sessionLoading) return;
    if (!window.confirm("Hentikan sesi pakan adaptif yang sedang berjalan?")) return;
    setSessionLoading(true);
    try {
      await api.control.stopFeedingSession();
      onSessionChange();
    } finally {
      setSessionLoading(false);
    }
  }

  return (
    <Card className="p-4">
      <div className="flex items-center gap-2 mb-3">
        <h3 className="font-semibold">Kondisi Air Saat Ini</h3>
        <Badge className="text-xs bg-slate-100 text-slate-500">Data Collection</Badge>
      </div>
      {wq && (
        <div className="space-y-2 text-sm mb-4">
          <div className="flex items-center gap-2">
            <span>{wq.phValue != null && wq.phValue >= 6.5 && wq.phValue <= 8.0 ? "✅" : "❌"}</span>
            <span>pH: {wq.phValue != null ? wq.phValue.toFixed(1) : "--"}</span>
          </div>
          <div className="flex items-center gap-2">
            <span>{wq.temperatureValue != null && wq.temperatureValue >= 25 && wq.temperatureValue <= 30 ? "✅" : "❌"}</span>
            <span>Suhu: {wq.temperatureValue != null ? wq.temperatureValue.toFixed(1) : "--"}°C</span>
          </div>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button disabled={manualLoading} onClick={handleManualFeed}>
          {manualSent ? "Terkirim!" : manualLoading ? "Mengirim..." : "Beri Pakan Sekarang"}
        </Button>
        {activeSession ? (
          <Button variant="destructive" disabled={sessionLoading} onClick={handleStopSession}>
            {sessionLoading ? "Menghentikan..." : "Hentikan Sesi Adaptif"}
          </Button>
        ) : (
          <Button variant="outline" disabled={sessionLoading} onClick={handleStartSession}>
            {sessionLoading ? "Memulai..." : "Mulai Sesi Adaptif"}
          </Button>
        )}
      </div>
    </Card>
  );
}

// ADAPTIVE SESSION DATA — REST polling sederhana (fetch on mount + refetch after start/stop;
// interval ringan hanya saat sesi aktif). ponytail: setInterval polos, upgrade ke WS bila perlu.
function useFeedingSessions() {
  const [sessions, setSessions] = useState<FeedingSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    try {
      const res = await api.feedingSessions.getAll({ page: 1, limit: 10 });
      if (res.success) setSessions(res.data);
      else setError("Gagal memuat sesi pakan");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memuat sesi pakan");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { refetch(); }, [refetch]);

  const activeSession = sessions.find((s) => s.endedAt == null) ?? null;

  useEffect(() => {
    if (!activeSession) return;
    const id = setInterval(refetch, 5000);
    return () => clearInterval(id);
  }, [activeSession, refetch]);

  return { sessions, activeSession, loading, error, refetch };
}

// ADAPTIVE SESSION HISTORY TABLE
function AdaptiveSessionHistoryTable({
  sessions,
  loading,
  error,
}: {
  sessions: FeedingSession[];
  loading: boolean;
  error: string | null;
}) {
  return (
    <Card className="p-4">
      <h3 className="font-semibold text-text-primary dark:text-slate-100 border-b pb-3 mb-4">
        Riwayat Sesi Pakan Adaptif
      </h3>
      <div className="overflow-y-auto max-h-[350px] pr-1 scrollbar-thin scrollbar-thumb-slate-300 dark:scrollbar-thumb-slate-700">
        {loading ? (
          <div className="space-y-4 py-4">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="flex gap-4 items-center justify-between">
                <Skeleton className="h-6 w-16" />
                <Skeleton className="h-6 w-16" />
                <Skeleton className="h-6 w-12" />
                <Skeleton className="h-6 w-16" />
                <Skeleton className="h-6 w-24" />
              </div>
            ))}
          </div>
        ) : error ? (
          <p className="text-red-500 text-sm py-4">{error}</p>
        ) : sessions.length === 0 ? (
          <p className="text-slate-400 text-sm py-4">Belum ada sesi pakan adaptif.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-white dark:bg-slate-900 z-10">
              <tr className="text-left text-slate-500 border-b">
                <th className="pb-2 bg-white dark:bg-slate-900">Mulai</th>
                <th className="pb-2 bg-white dark:bg-slate-900">Mode</th>
                <th className="pb-2 bg-white dark:bg-slate-900">Dosis</th>
                <th className="pb-2 bg-white dark:bg-slate-900">Durasi</th>
                <th className="pb-2 bg-white dark:bg-slate-900">Alasan Berhenti</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((s) => {
                const dateObj = new Date(s.startedAt);
                const formattedTime = isToday(dateObj) ? format(dateObj, "HH:mm") : format(dateObj, "dd/MM HH:mm");
                const reason = s.stopReason ? STOP_REASON_LABEL[s.stopReason] : null;
                // ponytail: fallback ke 'adaptive' hanya untuk baris lama dari sebelum
                // migrasi mode berjalan (backend @default sudah menjamin ini terisi).
                const mode = SESSION_MODE_LABEL[s.mode ?? 'adaptive'];
                return (
                  <tr key={s.id} className="border-b last:border-0 hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-colors">
                    <td className="py-2.5 font-mono text-xs">{formattedTime}</td>
                    <td className="py-2.5"><Badge className={mode.className}>{mode.label}</Badge></td>
                    <td className="py-2.5 font-mono text-xs">{s.doseCount}</td>
                    <td className="py-2.5 font-mono text-xs">{Math.round(s.totalDurationSeconds)}s</td>
                    <td className="py-2.5">
                      {reason ? (
                        <Badge className={reason.className}>{reason.label}</Badge>
                      ) : (
                        <Badge className="bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400">Berjalan</Badge>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </Card>
  );
}

// FEEDING SESSION TABLE
function FeedingSessionTable() {
  const [filter, setFilter] = useState<"live" | "24h" | "7d">("live");
  const [page, setPage] = useState(1);
  const limit = 10;

  // For API-based filters (24h, 7d)
  const [apiData, setApiData] = useState<FeedingLog[]>([]);
  const [totalItems, setTotalItems] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // For live filter, read from store
  const feedingHistory = useSensorStore((s) => s.feedingHistory);
  // Live sessions are filtered for today
  const liveSessions = feedingHistory.filter((f) => isToday(new Date(f.recordedAt)));

  // Reset to page 1 whenever filter changes
  useEffect(() => {
    setPage(1);
  }, [filter]);

  useEffect(() => {
    if (filter === "live") {
      setApiData([]);
      setTotalItems(0);
      setLoading(false);
      setError(null);
      return;
    }

    let isMounted = true;
    async function fetchData() {
      setLoading(true);
      setError(null);
      try {
        const hours = filter === "24h" ? 24 : 7 * 24;
        const startDate = new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();
        const res = await api.telemetry.getFeeding({
          page,
          limit,
          startDate,
        });
        if (isMounted) {
          if (res.success) {
            setApiData(res.data);
            setTotalItems(res.meta.total);
          } else {
            setError("Gagal memuat data");
          }
        }
      } catch (err: any) {
        if (isMounted) {
          setError(err?.message || "Gagal memuat data");
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    }

    fetchData();
    return () => {
      isMounted = false;
    };
  }, [filter, page]);

  // Determine actual display dataset & total items
  const displayData = filter === "live" ? liveSessions : apiData;
  const total = filter === "live" ? liveSessions.length : totalItems;
  const totalPages = Math.ceil(total / limit) || 1;

  // Local pagination for live data
  const paginatedData = filter === "live"
    ? displayData.slice((page - 1) * limit, page * limit)
    : displayData;

  return (
    <Card className="p-4">
      {/* Tab Filter Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between border-b pb-3 mb-4 gap-3">
        <h3 className="font-semibold text-text-primary dark:text-slate-100">
          {filter === "live"
            ? "Sesi Pakan Live (Hari Ini)"
            : filter === "24h"
            ? "Sesi Pakan 24 Jam Terakhir"
            : "Sesi Pakan 7 Hari Terakhir"}
        </h3>
        <div className="flex bg-slate-100 dark:bg-slate-800 rounded-lg p-1 text-xs font-medium self-start sm:self-auto">
          {(["live", "24h", "7d"] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setFilter(tab)}
              className={cn(
                "px-3 py-1.5 rounded-md transition-all cursor-pointer",
                filter === tab
                  ? "bg-white dark:bg-slate-700 text-primary-600 dark:text-white shadow-sm font-semibold"
                  : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
              )}
            >
              {tab === "live" ? "Live" : tab === "24h" ? "24 Jam" : "7 Hari"}
            </button>
          ))}
        </div>
      </div>

      {/* Overflow Scroll Container */}
      <div className="overflow-y-auto max-h-[350px] pr-1 scrollbar-thin scrollbar-thumb-slate-300 dark:scrollbar-thumb-slate-700">
        {loading ? (
          <div className="space-y-4 py-4">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="flex gap-4 items-center justify-between">
                <Skeleton className="h-6 w-16" />
                <Skeleton className="h-6 w-20" />
                <Skeleton className="h-6 w-20" />
                <Skeleton className="h-6 w-12" />
                <Skeleton className="h-6 w-16" />
              </div>
            ))}
          </div>
        ) : error ? (
          <p className="text-red-500 text-sm py-4">{error}</p>
        ) : paginatedData.length === 0 ? (
          <p className="text-slate-400 text-sm py-4">
            {filter === "live"
              ? "Belum ada sesi hari ini."
              : "Tidak ada sesi pakan dalam periode ini."}
          </p>
        ) : (
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-white dark:bg-slate-900 z-10">
              <tr className="text-left text-slate-500 border-b">
                <th className="pb-2 bg-white dark:bg-slate-900">Waktu</th>
                <th className="pb-2 bg-white dark:bg-slate-900">Pemicu</th>
                <th className="pb-2 bg-white dark:bg-slate-900">Dosis ke-</th>
                <th className="pb-2 bg-white dark:bg-slate-900">Durasi</th>
              </tr>
            </thead>
            <tbody>
              {paginatedData.map((s, index) => {
                const dateObj = new Date(s.recordedAt);
                const isItemToday = isToday(dateObj);
                const formattedTime = isItemToday
                  ? format(dateObj, "HH:mm")
                  : format(dateObj, "dd/MM HH:mm");

                return (
                  <tr key={index} className="border-b last:border-0 hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-colors">
                    <td className="py-2.5 font-mono text-xs">{formattedTime}</td>
                    <td className="py-2.5">
                      {(() => {
                        const t = FEED_TRIGGER_LABEL[s.feedEvent ?? ""] ?? FEED_TRIGGER_LABEL.schedule;
                        return <Badge className={t.className}>{t.label}</Badge>;
                      })()}
                    </td>
                    <td className="py-2.5 font-mono text-xs">{s.feedAmount ?? "--"}</td>
                    <td className="py-2.5 font-mono text-xs">
                      {s.feedEvent === "unconfirmed" ? "--" : `${s.durationSeconds ?? "--"}s`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Pagination Controls */}
      {totalPages > 1 && !loading && !error && (
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between border-t pt-3 mt-4 text-xs gap-3">
          <p className="text-slate-500 dark:text-slate-400">
            Menampilkan {Math.min(total, (page - 1) * limit + 1)} - {Math.min(total, page * limit)} dari {total} data
          </p>
          <div className="flex items-center gap-2 self-end sm:self-auto">
            <Button
              variant="outline"
              size="sm"
              disabled={page === 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1 h-8 text-xs cursor-pointer"
            >
              Sebelumnya
            </Button>
            <div className="flex items-center gap-1 px-3 py-1 bg-slate-50 dark:bg-slate-800 rounded-md font-mono border dark:border-slate-700">
              <span className="font-bold text-slate-800 dark:text-white">{page}</span>
              <span className="text-slate-400">/</span>
              <span className="text-slate-500">{totalPages}</span>
            </div>
            <Button
              variant="outline"
              size="sm"
              disabled={page === totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-3 py-1 h-8 text-xs cursor-pointer"
            >
              Berikutnya
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}

// SCHEDULE SETTINGS
function ScheduleSettings() {
  const feedingFromStore = useSensorStore((s) => s.feeding);
  // null = state belum diketahui (loading), boolean = nilai aktual
  const [scheduleEnabled, setScheduleEnabled] = useState<boolean | null>(
    feedingFromStore !== null ? feedingFromStore.scheduleEnabled : null
  );
  const [stateLoading, setStateLoading] = useState(feedingFromStore === null);
  const [toggleLoading, setToggleLoading] = useState(false);
  const [entries, setEntries] = useState<ScheduleEntry[]>([]);
  const [schedLoading, setSchedLoading] = useState(false);
  const [schedSaved, setSchedSaved] = useState(false);
  const [maxCm, setMaxCm] = useState<number>(9.0);
  const [tankLoading, setTankLoading] = useState(false);
  const [tankSaved, setTankSaved] = useState(false);
  const [durationSec, setDurationSec] = useState<number>(1);
  const [durationLoading, setDurationLoading] = useState(false);
  const [durationSaved, setDurationSaved] = useState(false);
  const [dispenseAngle, setDispenseAngle] = useState<number>(110);
  const [angleLoading, setAngleLoading] = useState(false);
  const [angleSaved, setAngleSaved] = useState(false);

  // Seed dari REST jika store belum punya data WS saat mount
  useEffect(() => {
    if (feedingFromStore !== null) {
      setStateLoading(false);
      return;
    }
    let cancelled = false;
    api.telemetry.getLatestFeeding('node2')
      .then((res) => {
        if (cancelled) return;
        setScheduleEnabled(res.data?.scheduleEnabled ?? true);
      })
      .catch(() => {
        if (!cancelled) setScheduleEnabled(true);
      })
      .finally(() => {
        if (!cancelled) setStateLoading(false);
      });
    return () => { cancelled = true; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Sinkronkan dari update WebSocket (MQTT telemetry)
  useEffect(() => {
    if (feedingFromStore === null) return;
    setScheduleEnabled(feedingFromStore.scheduleEnabled);
    setStateLoading(false);
  }, [feedingFromStore]);

  useEffect(() => {
    api.control.getSchedule().then((res) => { if (res.data) setEntries(res.data); }).catch(() => {});
    api.control.getSettings().then((res) => { if (res.data) setMaxCm(res.data.feedMaxDistanceCm); }).catch(() => {});
  }, []);

  async function handleToggle(enabled: boolean) {
    if (stateLoading || toggleLoading || scheduleEnabled === null || scheduleEnabled === enabled) return;
    const prev = scheduleEnabled;
    setToggleLoading(true);
    setScheduleEnabled(enabled); // optimistic update
    try { await api.control.feedingSchedule(enabled); }
    catch { setScheduleEnabled(prev); } // revert ke state sebelumnya jika gagal
    finally { setToggleLoading(false); }
  }

  async function saveDuration() {
    if (durationLoading) return;
    setDurationLoading(true);
    try {
      await api.control.feedingDuration(durationSec);
      setDurationSaved(true);
      setTimeout(() => setDurationSaved(false), 3000);
    } finally { setDurationLoading(false); }
  }

  async function saveAngle() {
    if (angleLoading) return;
    setAngleLoading(true);
    try {
      await api.control.feedingAngle(dispenseAngle);
      setAngleSaved(true);
      setTimeout(() => setAngleSaved(false), 3000);
    } finally { setAngleLoading(false); }
  }

  function addEntry() {
    if (entries.length >= 8) return;
    setEntries((prev) => [...prev, { hour: 8, minute: 0 }]);
  }

  function removeEntry(idx: number) {
    setEntries((prev) => prev.filter((_, i) => i !== idx));
  }

  function updateEntry(idx: number, field: "hour" | "minute", value: number) {
    setEntries((prev) => prev.map((e, i) => i === idx ? { ...e, [field]: value } : e));
  }

  async function saveSchedule() {
    if (schedLoading || entries.length === 0) return;
    setSchedLoading(true);
    try {
      await api.control.updateSchedule(entries);
      setSchedSaved(true);
      setTimeout(() => setSchedSaved(false), 3000);
    } finally { setSchedLoading(false); }
  }

  async function saveTank() {
    if (tankLoading) return;
    setTankLoading(true);
    try {
      await api.control.updateSettings(maxCm);
      setTankSaved(true);
      setTimeout(() => setTankSaved(false), 3000);
    } finally { setTankLoading(false); }
  }

  return (
    <div className="space-y-6">
      {/* A — Toggle */}
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium">Jadwal Otomatis</span>
          <Badge className={
            stateLoading || scheduleEnabled === null
              ? "bg-slate-100 text-slate-400 dark:bg-slate-700 dark:text-slate-500"
              : scheduleEnabled
              ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400"
              : "bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-400"
          }>
            {stateLoading || scheduleEnabled === null ? "Memuat..." : scheduleEnabled ? "Aktif" : "Nonaktif"}
          </Badge>
        </div>
        <div className="flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden ml-auto">
          {([true, false] as const).map((val) => (
            <button key={String(val)}
              disabled={stateLoading || toggleLoading || scheduleEnabled === null || scheduleEnabled === val}
              onClick={() => handleToggle(val)}
              className={cn("px-4 py-1.5 text-sm font-medium transition-colors",
                scheduleEnabled === val ? "bg-blue-600 text-white"
                : "bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700",
                (stateLoading || toggleLoading || scheduleEnabled === null) && "opacity-50 cursor-not-allowed")}>
              {val ? "Aktifkan" : "Nonaktifkan"}
            </button>
          ))}
        </div>
      </div>

      {/* B — Schedule list */}
      <div>
        <h4 className="text-sm font-medium mb-2">Jadwal Pakan</h4>
        <div className="space-y-2 mb-2">
          {entries.map((entry, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <select value={entry.hour} onChange={(e) => updateEntry(idx, "hour", Number(e.target.value))}
                className="border rounded px-2 py-1 text-sm w-20 font-mono bg-white dark:bg-slate-800">
                {Array.from({ length: 24 }, (_, h) => (
                  <option key={h} value={h}>{String(h).padStart(2, "0")}</option>
                ))}
              </select>
              <span className="text-slate-400 font-mono">:</span>
              <select value={entry.minute} onChange={(e) => updateEntry(idx, "minute", Number(e.target.value))}
                className="border rounded px-2 py-1 text-sm w-20 font-mono bg-white dark:bg-slate-800">
                {[0, 15, 30, 45].map((m) => (
                  <option key={m} value={m}>{String(m).padStart(2, "0")}</option>
                ))}
              </select>
              <button onClick={() => removeEntry(idx)}
                className="text-red-500 hover:text-red-700 text-xs px-2 py-1 border border-red-200 rounded">
                Hapus
              </button>
            </div>
          ))}
        </div>
        {entries.length < 8 && (
          <button onClick={addEntry} className="text-blue-600 text-sm hover:underline mb-3">
            + Tambah Jam
          </button>
        )}
        <p className="text-xs text-slate-400 mb-3">Maksimal 8 jadwal. Semua waktu dalam WIB.</p>
        <Button onClick={saveSchedule} disabled={schedLoading || entries.length === 0} size="sm">
          {schedSaved ? "Tersimpan!" : schedLoading ? "Menyimpan..." : "Simpan Jadwal"}
        </Button>
      </div>

      {/* C — Tank capacity */}
      <div>
        <h4 className="text-sm font-medium mb-2">Kapasitas Tangki Pakan</h4>
        <div className="flex items-center gap-3 mb-1">
          <input type="number" min={1} max={100} step={0.5} value={maxCm}
            onChange={(e) => setMaxCm(Number(e.target.value))}
            className="border rounded px-2 py-1 text-sm w-24 font-mono" />
          <span className="text-sm text-slate-500">cm</span>
        </div>
        <p className="text-xs text-slate-400 mb-3">
          Jarak sensor dari tutup ke permukaan pakan saat tangki kosong.
        </p>
        <Button onClick={saveTank} disabled={tankLoading} size="sm" variant="outline">
          {tankSaved ? "Tersimpan!" : tankLoading ? "Menyimpan..." : "Simpan"}
        </Button>
      </div>

      {/* D — Servo Duration */}
      <div>
        <h4 className="text-sm font-medium mb-2">Durasi Buka Servo</h4>
        <div className="flex items-center gap-3 mb-1">
          <input
            type="number"
            min={1}
            max={60}
            step={1}
            value={durationSec}
            onChange={(e) => setDurationSec(Math.max(1, Math.min(60, Number(e.target.value))))}
            className="border rounded px-2 py-1 text-sm w-24 font-mono bg-white dark:bg-slate-800"
          />
          <span className="text-sm text-slate-500">detik</span>
        </div>
        <p className="text-xs text-slate-400 mb-3">
          Durasi servo dispenser terbuka saat pemberian pakan (1–60 detik). Dikirim ke Node 2 via MQTT.
        </p>
        <Button onClick={saveDuration} disabled={durationLoading} size="sm" variant="outline">
          {durationSaved ? "Terkirim!" : durationLoading ? "Mengirim..." : "Kirim Durasi"}
        </Button>
      </div>

      {/* E — Dispense Angle */}
      <div>
        <h4 className="text-sm font-medium mb-2">Sudut Buka Servo</h4>
        <div className="flex items-center gap-3 mb-1">
          <input
            type="number"
            min={0}
            max={180}
            step={1}
            value={dispenseAngle}
            onChange={(e) => setDispenseAngle(Math.max(0, Math.min(180, Number(e.target.value))))}
            className="border rounded px-2 py-1 text-sm w-24 font-mono bg-white dark:bg-slate-800"
          />
          <span className="text-sm text-slate-500">derajat</span>
        </div>
        <p className="text-xs text-slate-400 mb-3">
          Sudut rotasi servo saat membuka katup dispenser (0–180°). Default: 110°.
        </p>
        <Button onClick={saveAngle} disabled={angleLoading} size="sm" variant="outline">
          {angleSaved ? "Terkirim!" : angleLoading ? "Mengirim..." : "Kirim Sudut"}
        </Button>
      </div>

      <div className="flex items-start gap-3 rounded-lg bg-blue-50 dark:bg-blue-900/20 p-3">
        <Info className="h-4 w-4 text-blue-500 mt-0.5 shrink-0" />
        <p className="text-xs text-blue-700 dark:text-blue-300 leading-relaxed">
          Perubahan jadwal, durasi, dan sudut servo langsung dikirim ke Node 2 via MQTT saat disimpan.
        </p>
      </div>
    </div>
  );
}

// TUNDA BUTTON
function TundaButton() {
  const [delay, setDelay] = useState(30);
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  async function handleTunda() {
    setLoading(true);
    try {
      await api.control.feedingOverride("node2", true, `Tunda ${delay} menit`);
      setSent(true);
      setTimeout(() => setSent(false), 3000);
    } finally { setLoading(false); }
  }

  return (
    <div className="flex items-center gap-2">
      <input type="number" min={1} max={120} value={delay}
        onChange={(e) => setDelay(Number(e.target.value))}
        className="w-24 border rounded px-2 py-1 text-sm" />
      <span className="text-sm text-slate-500">menit</span>
      <Button variant="outline" onClick={handleTunda} disabled={loading}>
        {sent ? "Terkirim!" : loading ? "Mengirim..." : "Tunda Sesi Berikutnya"}
      </Button>
    </div>
  );
}

// ─── RINGKASAN TAB — seluruh isi halaman feeder lama, dipindah apa adanya ────

function RingkasanTab() {
  const feeding = useSensorStore((s) => s.feeding);
  const { sessions, activeSession, loading: sessionsLoading, error: sessionsError, refetch: refetchSessions } = useFeedingSessions();

  // feedLevel null = ultrasonik mengembalikan -1 (sensor error/teroksidasi), BUKAN
  // tangki aman. Sebelumnya kedua cabang gagal lalu jatuh ke "safe", sehingga sensor
  // rusak tampil hijau "Cukup" di atas tabung 0% — kegagalan yang menyamar jadi normal.
  const feedLevelStatus =
    feeding == null || feeding.feedLevel == null ? "unknown"
    : feeding.feedLevel < 10 ? "critical"
    : feeding.feedLevel < 30 ? "warning"
    : "safe";

  const feedBarColor = {
    safe: "bg-emerald-500",
    warning: "bg-amber-500",
    critical: "bg-red-500",
    unknown: "bg-slate-400",
  }[feedLevelStatus];

  const feedLevelBadge = {
    safe:     { label: "Cukup",        className: "bg-green-100 text-green-700" },
    warning:  { label: "Rendah",       className: "bg-yellow-100 text-yellow-700" },
    critical: { label: "Kritis",       className: "bg-red-100 text-red-700" },
    unknown:  { label: "Sensor Error", className: "bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300" },
  }[feedLevelStatus];

  return (
    <>
      <NtpAlert />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-6">
        <Card className="lg:row-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Container className="h-4 w-4 text-text-muted" />
              Level Pakan
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex flex-col items-center">
              <div className="relative w-32 h-48 rounded-2xl border-2 border-slate-300 dark:border-slate-600 overflow-hidden mb-4">
                <div className={cn("absolute bottom-0 left-0 right-0 transition-all duration-1000 rounded-b-xl", feedBarColor)}
                  style={{ height: `${feeding?.feedLevel ?? 0}%` }}>
                  <div className="absolute top-0 left-0 right-0 h-2 bg-white/20 rounded-full" />
                </div>
                <div className="absolute inset-0 flex items-center justify-center">
                  <span className="text-2xl font-bold font-mono text-text-primary dark:text-white drop-shadow-sm">
                    {feeding?.feedLevel != null ? formatPercent(feeding.feedLevel) : "--"}
                  </span>
                </div>
              </div>
              <Badge className={feedLevelBadge.className}>{feedLevelBadge.label}</Badge>
              {feedLevelStatus === "unknown" && (
                <p className="text-xs text-slate-500 mt-2 text-center max-w-[12rem]">
                  Sensor ultrasonik tidak membaca. Pemberian pakan tetap berjalan dan tercatat.
                </p>
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Status Override</CardTitle></CardHeader>
          <CardContent>
            {feeding?.overrideStatus ? (
              <div className="rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 p-4">
                <p className="text-sm font-medium text-amber-800 dark:text-amber-300">Pakan Tertunda</p>
                <p className="text-xs text-amber-600 dark:text-amber-400 mt-1">Override aktif dari node vision</p>
              </div>
            ) : (
              <div className="rounded-lg bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-800 p-4">
                <p className="text-sm font-medium text-emerald-800 dark:text-emerald-300">Jadwal Aktif</p>
                <p className="text-xs text-emerald-600 dark:text-emerald-400 mt-1">Tidak ada override dari sistem vision</p>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Tunda Sesi Berikutnya</CardTitle></CardHeader>
          <CardContent><TundaButton /></CardContent>
        </Card>
      </div>

      <div className="mb-4">
        <Card>
          <CardHeader><CardTitle>Jadwal Otomatis</CardTitle></CardHeader>
          <CardContent><ScheduleSettings /></CardContent>
        </Card>
      </div>
      <div className="mb-4">
        <FeedingControlsPanel activeSession={activeSession} onSessionChange={refetchSessions} />
      </div>
      <div className="mb-4">
        <AdaptiveSessionHistoryTable sessions={sessions} loading={sessionsLoading} error={sessionsError} />
      </div>
      <div className="mb-4"><FeedingSessionTable /></div>
    </>
  );
}

// ─── INFERENSI TAB (Phase 7) ─────────────────────────────────────────────────
// Kontrak §1.1/§1.2 PLAN Phase 7. Latensi inferensi hardware terukur: 1068 ms/frame.
// 1068 ms adalah hasil bench sunyi. Di lapangan pada burst 180 frame (2026-07-29)
// terukur 1051–1487 ms, rata-rata ~1160 ms — TaskMQTT/WiFi ikut berebut CPU.
// Estimasi durasi memakai rata-rata lapangan supaya angkanya tidak terlalu optimis.
const CV_INFERENCE_MS = 1160;

// KONTROL APPETITE — τ, freqHigh, freqMed, frames, intervalMs + burst manual.
// Estimasi durasi burst dihitung hidup: N × 1068 + (N−1) × interval (§5 PLAN Phase 7).
function AppetiteControl({
  settings,
  onSaved,
}: {
  settings: FeedingSettings["appetite"];
  onSaved: (a: FeedingSettings["appetite"]) => void;
}) {
  const [tau, setTau] = useState(settings.tau);
  const [freqHigh, setFreqHigh] = useState(settings.freqHigh);
  const [freqMed, setFreqMed] = useState(settings.freqMed);
  const [frames, setFrames] = useState(settings.frames);
  const [intervalMs, setIntervalMs] = useState(settings.intervalMs);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [bursting, setBursting] = useState(false);
  const [burstSent, setBurstSent] = useState(false);

  const durationMs = frames * CV_INFERENCE_MS + Math.max(0, frames - 1) * intervalMs;

  const errors: string[] = [];
  if (!(tau >= 0.05 && tau <= 0.95)) errors.push("τ harus di antara 0.05–0.95.");
  if (!(freqHigh >= 0.05 && freqHigh <= 1)) errors.push("freqHigh harus di antara 0.05–1.00.");
  if (!(freqMed >= 0.05 && freqMed <= 1)) errors.push("freqMed harus di antara 0.05–1.00.");
  // Batas atas = CV_MAX_FRAMES firmware (config.h). Permintaan di atas ini
  // di-clamp diam-diam oleh node3, jadi form menolaknya lebih dulu.
  if (!(frames >= 1 && frames <= 300)) errors.push("Frames harus di antara 1–300.");
  // Jeda 0 SAH dan justru default: inferensi 1068 ms sudah jadi jeda alami
  // (~0,94 fps). Interval > 0 murni waktu mati yang memperkecil cakupan sampling.
  if (!(intervalMs >= 0 && intervalMs <= 5000)) errors.push("Interval harus di antara 0–5000 ms.");
  if (freqMed >= freqHigh) errors.push("freqMed harus lebih kecil dari freqHigh.");
  const invalid = errors.length > 0;

  async function save() {
    if (saving || invalid) return;
    setSaving(true);
    setSaveError(null);
    try {
      const res = await api.feedingSettings.update({ appetite: { tau, freqHigh, freqMed, frames, intervalMs } });
      onSaved(res.data.appetite);
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch {
      setSaveError("Gagal menyimpan setting appetite.");
    } finally {
      setSaving(false);
    }
  }

  async function burstNow() {
    if (bursting) return;
    setBursting(true);
    try {
      await api.control.appetiteBurstNow();
      setBurstSent(true);
      setTimeout(() => setBurstSent(false), 3000);
    } catch {
      // silent — hasil burst datang lewat MQTT; owner bisa coba lagi
    } finally {
      setBursting(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 items-center">
        <label className="text-sm text-muted-foreground">τ (ambang P(ikan)/frame)</label>
        <input type="number" value={tau} onChange={(e) => setTau(Number(e.target.value))}
          className="w-28 rounded border px-2 py-1 text-sm" min={0.05} max={0.95} step={0.01} />

        <label className="text-sm text-muted-foreground">freqHigh (→ TINGGI)</label>
        <input type="number" value={freqHigh} onChange={(e) => setFreqHigh(Number(e.target.value))}
          className="w-28 rounded border px-2 py-1 text-sm" min={0.05} max={1} step={0.01} />

        <label className="text-sm text-muted-foreground">freqMed (→ SEDANG)</label>
        <input type="number" value={freqMed} onChange={(e) => setFreqMed(Number(e.target.value))}
          className="w-28 rounded border px-2 py-1 text-sm" min={0.05} max={1} step={0.01} />

        <label className="text-sm text-muted-foreground">Frames per burst</label>
        <input type="number" value={frames} onChange={(e) => setFrames(Number(e.target.value))}
          className="w-28 rounded border px-2 py-1 text-sm" min={1} max={300} step={1} />

        <label className="text-sm text-muted-foreground">Interval antar frame (ms)</label>
        <input type="number" value={intervalMs} onChange={(e) => setIntervalMs(Number(e.target.value))}
          className="w-28 rounded border px-2 py-1 text-sm" min={0} max={5000} step={50} />
      </div>

      <p className="text-xs text-slate-500 dark:text-slate-400">
        Estimasi durasi burst:{" "}
        <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
          {durationMs >= 90_000
            ? `${Math.floor(durationMs / 60_000)} menit ${Math.round((durationMs % 60_000) / 1000)} detik`
            : `${(durationMs / 1000).toFixed(1)} detik`}
        </span>{" "}
        ({frames} frame × {CV_INFERENCE_MS} ms + {Math.max(0, frames - 1)} jeda × {intervalMs} ms)
      </p>

      {errors.map((msg) => (
        <p key={msg} className="text-xs text-red-500">{msg}</p>
      ))}
      {saveError && <p className="text-xs text-red-500">{saveError}</p>}

      <div className="flex flex-wrap gap-2">
        <Button onClick={save} disabled={saving || invalid} size="sm">
          {saved ? "Tersimpan!" : saving ? "Menyimpan..." : "Simpan"}
        </Button>
        <Button variant="outline" onClick={burstNow} disabled={bursting} size="sm">
          {burstSent ? "Terkirim!" : bursting ? "Mengirim..." : "Burst Sekarang"}
        </Button>
      </div>
    </div>
  );
}

// KONTROL LEFTOVER — toggle, cellThreshold, coverageMin (grid 8x6).
function LeftoverControl({
  settings,
  onSaved,
}: {
  settings: FeedingSettings["leftover"];
  onSaved: (l: FeedingSettings["leftover"]) => void;
}) {
  const [enabled, setEnabled] = useState(settings.enabled);
  const [cellThreshold, setCellThreshold] = useState(settings.cellThreshold);
  const [coverageMin, setCoverageMin] = useState(settings.coverageMin);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const errors: string[] = [];
  if (!(cellThreshold >= 0.05 && cellThreshold <= 0.99)) errors.push("cellThreshold harus di antara 0.05–0.99.");
  if (!(coverageMin >= 1 && coverageMin <= 48)) errors.push("coverageMin harus di antara 1–48.");
  const invalid = errors.length > 0;

  async function save() {
    if (saving || invalid) return;
    setSaving(true);
    setSaveError(null);
    try {
      const res = await api.feedingSettings.update({ leftover: { enabled, cellThreshold, coverageMin } });
      onSaved(res.data.leftover);
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch {
      setSaveError("Gagal menyimpan setting leftover.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-4">
        <span className="text-sm font-medium">Deteksi Sisa Pakan</span>
        <div className="flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden">
          {([true, false] as const).map((val) => (
            <button key={String(val)}
              disabled={enabled === val}
              onClick={() => setEnabled(val)}
              className={cn("px-4 py-1.5 text-sm font-medium transition-colors cursor-pointer",
                enabled === val ? "bg-blue-600 text-white"
                  : "bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700",
                enabled === val && "cursor-default")}>
              {val ? "Aktif" : "Nonaktif"}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 items-center">
        <label className="text-sm text-muted-foreground">cellThreshold</label>
        <input type="number" value={cellThreshold} onChange={(e) => setCellThreshold(Number(e.target.value))}
          className="w-28 rounded border px-2 py-1 text-sm" min={0.05} max={0.99} step={0.01} />

        <label className="text-sm text-muted-foreground">coverageMin (sel, grid 8×6)</label>
        <input type="number" value={coverageMin} onChange={(e) => setCoverageMin(Number(e.target.value))}
          className="w-28 rounded border px-2 py-1 text-sm" min={1} max={48} step={1} />
      </div>

      {errors.map((msg) => (
        <p key={msg} className="text-xs text-red-500">{msg}</p>
      ))}
      {saveError && <p className="text-xs text-red-500">{saveError}</p>}

      <Button onClick={save} disabled={saving || invalid} size="sm">
        {saved ? "Tersimpan!" : saving ? "Menyimpan..." : "Simpan"}
      </Button>
    </div>
  );
}

// LOOP PAKAN ADAPTIF — toggle, doseDurationS, maxDoses, doseGapS.
function AdaptiveFeedingControl({
  settings,
  onSaved,
}: {
  settings: FeedingSettings["adaptiveFeeding"];
  onSaved: (a: FeedingSettings["adaptiveFeeding"]) => void;
}) {
  const [enabled, setEnabled] = useState(settings.enabled);
  const [doseDurationS, setDoseDurationS] = useState(settings.doseDurationS);
  const [maxDoses, setMaxDoses] = useState(settings.maxDoses);
  const [doseGapS, setDoseGapS] = useState(settings.doseGapS);
  // Phase 10 — kontrak beku §3.3. Dua sakelar uji penghematan pakan; label menjelaskan
  // akibatnya (bukan nama field) karena operator menekannya tiap pagi di tepi tambak,
  // salah tekan = satu hari data terbuang.
  const [stopEnabled, setStopEnabled] = useState(settings.stopEnabled);
  const [doseSmoothingEnabled, setDoseSmoothingEnabled] = useState(settings.doseSmoothingEnabled);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const errors: string[] = [];
  if (!(doseDurationS >= 1 && doseDurationS <= 30)) errors.push("doseDurationS harus di antara 1–30.");
  if (!(maxDoses >= 1 && maxDoses <= 20)) errors.push("maxDoses harus di antara 1–20.");
  if (!(doseGapS >= 10 && doseGapS <= 3600)) errors.push("doseGapS harus di antara 10–3600.");
  const invalid = errors.length > 0;

  async function save() {
    if (saving || invalid) return;
    setSaving(true);
    setSaveError(null);
    try {
      const res = await api.feedingSettings.update({
        adaptiveFeeding: { enabled, doseDurationS, maxDoses, doseGapS, stopEnabled, doseSmoothingEnabled },
      });
      onSaved(res.data.adaptiveFeeding);
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch {
      setSaveError("Gagal menyimpan setting loop adaptif.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-4">
        <span className="text-sm font-medium">Loop Pakan Adaptif</span>
        <div className="flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden">
          {([true, false] as const).map((val) => (
            <button key={String(val)}
              disabled={enabled === val}
              onClick={() => setEnabled(val)}
              className={cn("px-4 py-1.5 text-sm font-medium transition-colors cursor-pointer",
                enabled === val ? "bg-blue-600 text-white"
                  : "bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700",
                enabled === val && "cursor-default")}>
              {val ? "Aktif" : "Nonaktif"}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 items-center">
        <label className="text-sm text-muted-foreground">Durasi dosis (detik)</label>
        <input type="number" value={doseDurationS} onChange={(e) => setDoseDurationS(Number(e.target.value))}
          className="w-28 rounded border px-2 py-1 text-sm" min={1} max={30} step={1} />

        <label className="text-sm text-muted-foreground">Maks. jumlah dosis</label>
        <input type="number" value={maxDoses} onChange={(e) => setMaxDoses(Number(e.target.value))}
          className="w-28 rounded border px-2 py-1 text-sm" min={1} max={20} step={1} />

        <label className="text-sm text-muted-foreground">Jeda antar dosis (detik)</label>
        <input type="number" value={doseGapS} onChange={(e) => setDoseGapS(Number(e.target.value))}
          className="w-28 rounded border px-2 py-1 text-sm" min={10} max={3600} step={10} />
      </div>

      {/* Phase 10 — dua sakelar mode baseline terkontrol (PLAN §4 WS-C butir 2). Ditekan
          operator tiap pagi selama trial; label menjelaskan akibatnya, bukan nama field. */}
      <div className="space-y-3 border-t pt-3">
        <div className="flex items-center justify-between gap-4">
          <span className="text-sm font-medium">Henti dini berbasis CV</span>
          <div className="flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden">
            {([true, false] as const).map((val) => (
              <button key={String(val)}
                disabled={stopEnabled === val}
                onClick={() => setStopEnabled(val)}
                className={cn("px-4 py-1.5 text-sm font-medium transition-colors cursor-pointer",
                  stopEnabled === val ? "bg-blue-600 text-white"
                    : "bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700",
                  stopEnabled === val && "cursor-default")}>
                {val ? "Aktif" : "Mati"}
              </button>
            ))}
          </div>
        </div>
        <p className={cn("text-xs leading-relaxed", stopEnabled ? "text-slate-500 dark:text-slate-400" : "text-amber-700 dark:text-amber-400")}>
          {stopEnabled
            ? "Sesi berhenti lebih awal saat nafsu makan rendah atau ada sisa pakan terdeteksi."
            : "Sesi selalu berjalan penuh sampai batas dosis (mode baseline pengujian) — nafsu makan dan sisa pakan tetap dicatat, tapi tidak menghentikan sesi."}
        </p>

        <div className="flex items-center justify-between gap-4">
          <span className="text-sm font-medium">Penyesuaian dosis otomatis</span>
          <div className="flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden">
            {([true, false] as const).map((val) => (
              <button key={String(val)}
                disabled={doseSmoothingEnabled === val}
                onClick={() => setDoseSmoothingEnabled(val)}
                className={cn("px-4 py-1.5 text-sm font-medium transition-colors cursor-pointer",
                  doseSmoothingEnabled === val ? "bg-blue-600 text-white"
                    : "bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700",
                  doseSmoothingEnabled === val && "cursor-default")}>
                {val ? "Aktif" : "Mati"}
              </button>
            ))}
          </div>
        </div>
        <p className={cn("text-xs leading-relaxed", doseSmoothingEnabled ? "text-slate-500 dark:text-slate-400" : "text-amber-700 dark:text-amber-400")}>
          {doseSmoothingEnabled
            ? "Batas dosis boleh naik satu tingkat sendiri bila tiga sesi terakhir semuanya kena batas maksimum."
            : "Dosis maksimum dikunci pada nilai yang diisi di atas — wajib mati selama pengujian terkontrol, kalau tidak takaran baseline diam-diam ikut naik dan penghematan pakan terhitung lebih besar dari sebenarnya."}
        </p>
      </div>

      {errors.map((msg) => (
        <p key={msg} className="text-xs text-red-500">{msg}</p>
      ))}
      {saveError && <p className="text-xs text-red-500">{saveError}</p>}

      <Button onClick={save} disabled={saving || invalid} size="sm">
        {saved ? "Tersimpan!" : saving ? "Menyimpan..." : "Simpan"}
      </Button>
    </div>
  );
}

// SPARKLINE probs per frame — bar sederhana, tanpa lib (ponytail: div height %, upgrade ke chart lib bila perlu tooltip/animasi).
function ProbsSparkline({ probs }: { probs: number[] }) {
  return (
    <div className="flex items-end gap-0.5 h-6" title={probs.map((p) => p.toFixed(3)).join(", ")}>
      {probs.map((p, i) => (
        <div key={i}
          className="w-1.5 bg-blue-400 dark:bg-blue-500 rounded-sm"
          style={{ height: `${Math.max(8, Math.min(100, p * 100))}%` }}
        />
      ))}
    </div>
  );
}

const GROUND_TRUTH_LABELS = ["TINGGI", "SEDANG", "RENDAH"] as const;

// Dropdown label ground truth per burst — PUT langsung on-change (pola optimistic sederhana, revert via refetch bila gagal diserahkan ke parent).
function BurstLabelSelect({
  burst,
  onLabeled,
}: {
  burst: AppetiteBurst;
  onLabeled: (b: AppetiteBurst) => void;
}) {
  const [saving, setSaving] = useState(false);

  async function handleChange(e: React.ChangeEvent<HTMLSelectElement>) {
    const value = e.target.value;
    const label = value === "" ? null : (value as (typeof GROUND_TRUTH_LABELS)[number]);
    setSaving(true);
    try {
      const res = await api.appetite.label(burst.id, label);
      onLabeled(res.data);
    } catch {
      // biarkan; select tetap menampilkan nilai lama karena state tidak diubah
    } finally {
      setSaving(false);
    }
  }

  return (
    <select
      value={burst.label ?? ""}
      onChange={handleChange}
      disabled={saving}
      className="border rounded px-2 py-1 text-xs bg-white dark:bg-slate-800"
    >
      <option value="">– (belum dilabel)</option>
      {GROUND_TRUTH_LABELS.map((l) => (
        <option key={l} value={l}>{l}</option>
      ))}
    </select>
  );
}

const CALIBRATION_BURST_LIMIT = 20;
const CALIBRATION_TARGET_LABELED = 30; // §8 metodologi: ≥30 burst berlabel, ≥10 per band

type BurstLabelFilter = "unlabeled" | "labeled" | "all";

const BURST_FILTER_LABEL: Record<BurstLabelFilter, string> = {
  unlabeled: "Belum Dilabeli",
  labeled: "Sudah Dilabeli",
  all: "Semua",
};

// KALIBRASI — tabel burst + probs sparkline + label ground truth, sweep ambang, terapkan hasil terbaik.
// Default filter "unlabeled" supaya alur kerja natural: buka tab, labeli yang muncul, daftar berkurang.
function CalibrationSection() {
  const [filter, setFilter] = useState<BurstLabelFilter>("unlabeled");
  const [page, setPage] = useState(1);
  const [bursts, setBursts] = useState<AppetiteBurst[]>([]);
  const [listTotal, setListTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Total keseluruhan + jumlah berlabel, lintas filter — dari metadata paginasi standar
  // (PaginatedResponse.meta.total di lib/api.ts), bukan angka karangan. limit=1 karena
  // hanya meta.total yang dipakai.
  const [totalCount, setTotalCount] = useState<number | null>(null);
  const [labeledCount, setLabeledCount] = useState<number | null>(null);
  const [countsError, setCountsError] = useState<string | null>(null);

  const [sweeping, setSweeping] = useState(false);
  const [sweepResult, setSweepResult] = useState<AppetiteSweepResponse | null>(null);
  const [sweepError, setSweepError] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const [applied, setApplied] = useState(false);

  const totalPages = Math.max(1, Math.ceil(listTotal / CALIBRATION_BURST_LIMIT));

  // showLoading=false untuk refetch diam-diam setelah aksi label — daftar saat ini tetap
  // tampil sampai data baru datang, tidak ada layar "Memuat..." yang mengagetkan.
  const refetchList = useCallback(async (showLoading: boolean) => {
    if (showLoading) setLoading(true);
    setLoadError(null);
    try {
      const labeledParam = filter === "all" ? undefined : filter === "labeled";
      const res = await api.appetite.bursts({ page, limit: CALIBRATION_BURST_LIMIT, labeled: labeledParam });
      setBursts(res.data);
      setListTotal(res.meta.total);
    } catch {
      setLoadError("Gagal memuat riwayat burst.");
    } finally {
      if (showLoading) setLoading(false);
    }
  }, [filter, page]);

  const refetchCounts = useCallback(async () => {
    try {
      const [allRes, labeledRes] = await Promise.all([
        api.appetite.bursts({ page: 1, limit: 1 }),
        api.appetite.bursts({ page: 1, limit: 1, labeled: true }),
      ]);
      setTotalCount(allRes.meta.total);
      setLabeledCount(labeledRes.meta.total);
      setCountsError(null);
    } catch {
      setCountsError("Gagal memuat jumlah burst.");
    }
  }, []);

  useEffect(() => { refetchList(true); }, [refetchList]);
  useEffect(() => { refetchCounts(); }, [refetchCounts]);

  function changeFilter(next: BurstLabelFilter) {
    if (next === filter) return;
    setFilter(next);
    setPage(1);
  }

  function handleLabeled(updated: AppetiteBurst) {
    // Refleksikan langsung di baris ini dulu (mis. skor tampil tanpa jeda), lalu
    // refetch diam-diam — server yang menentukan apakah baris ini masih cocok
    // dengan filter aktif (mis. hilang dari daftar "Belum Dilabeli").
    setBursts((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
    refetchList(false);
    refetchCounts();
  }

  async function runSweep() {
    if (sweeping) return;
    setSweeping(true);
    setSweepError(null);
    try {
      const res = await api.appetite.sweep();
      setSweepResult(res.data);
    } catch {
      setSweepError("Sweep gagal — pastikan ada cukup burst berlabel (lihat §8 metodologi kalibrasi).");
    } finally {
      setSweeping(false);
    }
  }

  async function applyBest() {
    if (!sweepResult || applying) return;
    setApplying(true);
    try {
      await api.feedingSettings.update({
        appetite: {
          tau: sweepResult.best.tau,
          freqHigh: sweepResult.best.freqHigh,
          freqMed: sweepResult.best.freqMed,
        } as FeedingSettings["appetite"],
      });
      setApplied(true);
      setTimeout(() => setApplied(false), 3000);
    } catch {
      // biarkan; owner bisa coba lagi
    } finally {
      setApplying(false);
    }
  }

  return (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle>Kalibrasi Ambang</CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        <div>
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-2">
            <h4 className="text-sm font-medium">Riwayat Burst</h4>
            <div className="flex bg-slate-100 dark:bg-slate-800 rounded-lg p-1 text-xs font-medium self-start sm:self-auto">
              {(Object.keys(BURST_FILTER_LABEL) as BurstLabelFilter[]).map((f) => (
                <button
                  key={f}
                  onClick={() => changeFilter(f)}
                  className={cn(
                    "px-3 py-1.5 rounded-md transition-all cursor-pointer",
                    filter === f
                      ? "bg-white dark:bg-slate-700 text-primary-600 dark:text-white shadow-sm font-semibold"
                      : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                  )}
                >
                  {BURST_FILTER_LABEL[f]}
                </button>
              ))}
            </div>
          </div>

          {countsError ? (
            <p className="text-xs text-red-500 mb-3">{countsError}</p>
          ) : totalCount != null && labeledCount != null ? (
            <p className="text-xs text-slate-500 mb-3">
              <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">{labeledCount}</span> dari{" "}
              <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">{totalCount}</span> burst sudah
              dilabeli — perlu ≥{CALIBRATION_TARGET_LABELED} untuk sweep yang bermakna (§8).
            </p>
          ) : null}

          {loading ? (
            <p className="text-sm text-muted-foreground">Memuat...</p>
          ) : loadError ? (
            <p className="text-red-500 text-sm">{loadError}</p>
          ) : bursts.length === 0 ? (
            <p className="text-slate-400 text-sm">
              {filter === "unlabeled" ? "Tidak ada burst yang belum dilabeli." : "Belum ada burst tercatat."}
            </p>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-sm whitespace-nowrap">
                  <thead>
                    <tr className="text-left text-slate-500 border-b">
                      <th className="pb-2 pr-4 font-medium">Waktu</th>
                      <th className="pb-2 pr-4 font-medium">Skor</th>
                      <th className="pb-2 pr-4 font-medium">Conf.</th>
                      <th className="pb-2 pr-4 font-medium">Probs per frame</th>
                      <th className="pb-2 pr-4 font-medium">Label Ground Truth</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bursts.map((b) => (
                      <tr key={b.id} className="border-b last:border-0">
                        <td className="py-2 pr-4 font-mono text-xs">{formatTime(b.recordedAt)}</td>
                        <td className="py-2 pr-4"><Badge>{b.score}</Badge></td>
                        <td className="py-2 pr-4 font-mono text-xs">{b.confidence.toFixed(3)}</td>
                        <td className="py-2 pr-4">
                          {b.probs && b.probs.length > 0
                            ? <ProbsSparkline probs={b.probs} />
                            : <span className="text-slate-400 text-xs">– (firmware lama)</span>}
                        </td>
                        <td className="py-2 pr-4"><BurstLabelSelect burst={b} onLabeled={handleLabeled} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center justify-between mt-3">
                <span className="text-xs text-slate-400">Halaman {page} dari {totalPages}</span>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={page <= 1 || loading}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    <ChevronLeft className="h-4 w-4" />
                    Sebelumnya
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={page >= totalPages || loading}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  >
                    Berikutnya
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </>
          )}
        </div>

        <div>
          <div className="flex items-center justify-between mb-2">
            <h4 className="text-sm font-medium">Sweep Ambang</h4>
            <Button size="sm" onClick={runSweep} disabled={sweeping}>
              {sweeping ? "Menjalankan..." : "Jalankan Sweep"}
            </Button>
          </div>
          {sweepError && <p className="text-xs text-red-500 mb-2">{sweepError}</p>}
          {sweepResult && (
            <div className="space-y-2">
              <p className="text-xs text-slate-500">{sweepResult.nLabeled} burst berlabel digunakan.</p>
              <div className="overflow-x-auto">
                <table className="w-full text-sm whitespace-nowrap">
                  <thead>
                    <tr className="text-left text-slate-500 border-b">
                      <th className="pb-2 pr-4 font-medium">τ</th>
                      <th className="pb-2 pr-4 font-medium">freqHigh</th>
                      <th className="pb-2 pr-4 font-medium">freqMed</th>
                      <th className="pb-2 pr-4 font-medium">Macro-F1</th>
                      <th className="pb-2 pr-4 font-medium">Exact Acc</th>
                      <th className="pb-2 pr-4 font-medium">Adjacent Acc</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sweepResult.grid.map((row, i) => {
                      const isBest =
                        row.tau === sweepResult.best.tau &&
                        row.freqHigh === sweepResult.best.freqHigh &&
                        row.freqMed === sweepResult.best.freqMed;
                      return (
                        <tr key={i} className={cn("border-b last:border-0", isBest && "bg-emerald-50 dark:bg-emerald-900/20 font-semibold")}>
                          <td className="py-2 pr-4 font-mono text-xs">{row.tau.toFixed(2)}</td>
                          <td className="py-2 pr-4 font-mono text-xs">{row.freqHigh.toFixed(2)}</td>
                          <td className="py-2 pr-4 font-mono text-xs">{row.freqMed.toFixed(2)}</td>
                          <td className="py-2 pr-4 font-mono text-xs">{row.macroF1.toFixed(3)}</td>
                          <td className="py-2 pr-4 font-mono text-xs">{row.exactAcc.toFixed(3)}</td>
                          <td className="py-2 pr-4 font-mono text-xs">{row.adjacentAcc.toFixed(3)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Button size="sm" variant="outline" onClick={applyBest} disabled={applying}>
                {applied ? "Diterapkan!" : applying ? "Menerapkan..." : "Terapkan ambang ini"}
              </Button>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

// TAB INFERENSI — 4 seksi (kontrak §7 PLAN Phase 7): appetite, leftover, loop adaptif, kalibrasi.
function InferensiTab() {
  const [settings, setSettings] = useState<FeedingSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api.feedingSettings.get()
      .then((res) => { if (!cancelled) setSettings(res.data); })
      .catch(() => { if (!cancelled) setError("Gagal memuat setting inferensi pakan. Backend mungkin belum tersedia."); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  if (loading) return <p className="text-sm text-muted-foreground">Memuat setting inferensi...</p>;
  if (error || !settings) return <p className="text-red-500 text-sm">{error ?? "Data tidak tersedia."}</p>;

  return (
    <>
      <Card className="mb-6">
        <CardHeader><CardTitle>Kontrol Appetite</CardTitle></CardHeader>
        <CardContent>
          <AppetiteControl
            settings={settings.appetite}
            onSaved={(a) => setSettings((s) => (s ? { ...s, appetite: a } : s))}
          />
        </CardContent>
      </Card>

      <Card className="mb-6">
        <CardHeader><CardTitle>Kontrol Leftover</CardTitle></CardHeader>
        <CardContent>
          <LeftoverControl
            settings={settings.leftover}
            onSaved={(l) => setSettings((s) => (s ? { ...s, leftover: l } : s))}
          />
        </CardContent>
      </Card>

      <Card className="mb-6">
        <CardHeader><CardTitle>Loop Pakan Adaptif</CardTitle></CardHeader>
        <CardContent>
          <AdaptiveFeedingControl
            settings={settings.adaptiveFeeding}
            onSaved={(a) => setSettings((s) => (s ? { ...s, adaptiveFeeding: a } : s))}
          />
        </CardContent>
      </Card>

      <CalibrationSection />
    </>
  );
}

// ─── PAGE ────────────────────────────────────────────────────────────────────

type FeederTab = "ringkasan" | "inferensi";

export default function FeederPage() {
  const [activeTab, setActiveTab] = useState<FeederTab>("ringkasan");

  return (
    <div className="animate-fade-in">
      <PageHeader title="Auto Feeder" description="Manajemen pemberian pakan otomatis" />

      <div className="flex gap-2 mb-6 bg-slate-100 dark:bg-slate-800 p-1.5 rounded-xl w-fit">
        <TabButton active={activeTab === "ringkasan"} onClick={() => setActiveTab("ringkasan")}>
          <span className="flex items-center gap-2">
            <Gauge className="h-4 w-4" />
            Ringkasan
          </span>
        </TabButton>
        <TabButton active={activeTab === "inferensi"} onClick={() => setActiveTab("inferensi")}>
          <span className="flex items-center gap-2">
            <BrainCircuit className="h-4 w-4" />
            Inferensi
          </span>
        </TabButton>
      </div>

      {activeTab === "ringkasan" ? <RingkasanTab /> : <InferensiTab />}
    </div>
  );
}
