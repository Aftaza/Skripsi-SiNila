"use client";

import { useState } from "react";
import { Button } from "@/components/ui";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api";
import { ShieldCheck } from "lucide-react";

// ─── PUMP TEST CARD ──────────────────────────────────────────────────────────

export function PumpTestCard({ nodeId, pumpFillStatus, pumpDrainStatus, samplingMode }: {
  nodeId: string;
  pumpFillStatus?:  boolean | null;
  pumpDrainStatus?: boolean | null;
  samplingMode?:    string | null;
}) {
  const [loadingFill,   setLoadingFill]   = useState(false);
  const [loadingDrain,  setLoadingDrain]  = useState(false);
  const [loadingResume, setLoadingResume] = useState(false);
  const isManual = samplingMode === 'MANUAL';

  void nodeId;

  const sendPump = async (pump: 'fill' | 'drain', on: boolean) => {
    const setLoading = pump === 'fill' ? setLoadingFill : setLoadingDrain;
    setLoading(true);
    try { await api.control.node1Pump({ pump, on }); }
    finally { setLoading(false); }
  };

  const sendResume = async () => {
    setLoadingResume(true);
    try { await api.control.node1Pump({ resume: true }); }
    finally { setLoadingResume(false); }
  };

  return (
    <div className="space-y-4">
      {isManual && (
        <div className="flex items-center justify-between rounded-lg bg-purple-50 dark:bg-purple-900/20 border border-purple-200 dark:border-purple-700 px-3 py-2">
          <span className="text-xs font-semibold text-purple-700 dark:text-purple-300">
            MODE TES — sampling pH dijeda
          </span>
          <button
            onClick={sendResume}
            disabled={loadingResume}
            className="text-xs rounded-md bg-purple-600 hover:bg-purple-700 text-white px-3 py-1 cursor-pointer disabled:opacity-50"
          >
            {loadingResume ? '...' : 'Resume Auto'}
          </button>
        </div>
      )}

      <p className="text-xs text-slate-500 flex items-center gap-1">
        <ShieldCheck className="h-3 w-3" />
        Pompa auto-mati setelah 60 detik untuk mencegah dry-run.
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-2">
          <div className="flex items-center gap-2">
            <span className={`w-2 h-2 rounded-full ${pumpFillStatus ? 'bg-green-500 animate-pulse' : 'bg-slate-300'}`} />
            <span className="text-sm font-medium">Pompa Isi</span>
            <span className="ml-auto text-xs text-slate-400">{pumpFillStatus ? 'NYALA' : 'MATI'}</span>
          </div>
          <p className="text-xs text-slate-500">Kolam → Wadah sampling</p>
          <div className="flex gap-2">
            <Button
              size="sm"
              onClick={() => sendPump('fill', true)}
              disabled={loadingFill}
              className={cn("flex-1 bg-cyan-600 hover:bg-cyan-700 text-white", pumpFillStatus === true && "ring-2 ring-cyan-300 ring-offset-1")}
            >
              {loadingFill ? '...' : 'ON'}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => sendPump('fill', false)}
              disabled={loadingFill}
              className={cn("flex-1 bg-slate-600", pumpFillStatus === false && "ring-2 ring-slate-400 ring-offset-1")}
            >
              {loadingFill ? '...' : 'OFF'}
            </Button>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-2">
          <div className="flex items-center gap-2">
            <span className={`w-2 h-2 rounded-full ${pumpDrainStatus ? 'bg-red-500 animate-pulse' : 'bg-slate-300'}`} />
            <span className="text-sm font-medium">Pompa Buang</span>
            <span className="ml-auto text-xs text-slate-400">{pumpDrainStatus ? 'NYALA' : 'MATI'}</span>
          </div>
          <p className="text-xs text-slate-500">Wadah sampling → Buang</p>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="destructive"
              onClick={() => sendPump('drain', true)}
              disabled={loadingDrain}
              className={cn("flex-1", pumpDrainStatus === true && "ring-2 ring-red-300 ring-offset-1")}
            >
              {loadingDrain ? '...' : 'ON'}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => sendPump('drain', false)}
              disabled={loadingDrain}
              className={cn("flex-1 bg-slate-600", pumpDrainStatus === false && "ring-2 ring-slate-400 ring-offset-1")}
            >
              {loadingDrain ? '...' : 'OFF'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
