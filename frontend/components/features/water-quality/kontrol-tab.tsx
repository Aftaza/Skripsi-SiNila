"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui";
import { useSensorStore } from "@/stores/sensor-store";
import { Droplets, ShieldCheck, FlaskConical, Droplet } from "lucide-react";
import type { OperationMode } from "./shared";
import { ThresholdControl } from "./threshold-control";
import { CalibrationControl } from "./calibration-control";
import { SamplingControl } from "./sampling-control";
import { PumpTestCard } from "./pump-test-card";
import { ValveControl } from "./valve-control";
import { ActuatorLogTable } from "./actuator-log-table";

// ─── KONTROL TAB (Phase 8 — D1: semua kontrol Node1) ────────────────────────

export function KontrolTab() {
  const waterQuality = useSensorStore((s) => s.waterQuality);

  const firmwareMode = (waterQuality?.waterMode ?? "MANUAL") as OperationMode;
  const samplingMode = waterQuality?.samplingMode ?? null;
  const samplingState = waterQuality?.samplingState ?? null;
  const pumpFillStatus = waterQuality?.pumpFillStatus ?? null;
  const pumpDrainStatus = waterQuality?.pumpDrainStatus ?? null;

  return (
    <>
      {/* Valve Control */}
      <Card className="mb-6" id="kontrol-valve">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Droplets className="h-4 w-4 text-cyan-500" />
            Kontrol Valve
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="mb-4">
            <ValveControl
              nodeId={waterQuality?.nodeId ?? "node1"}
              firmwareMode={firmwareMode}
              valveIsiStatus={waterQuality?.valveIsiStatus}
              valveKurasStatus={waterQuality?.valveKurasStatus}
              drainSeq={waterQuality?.drainSeq}
              waterLevelValid={waterQuality?.waterLevelValid}
            />
          </div>
          <div className="flex items-center gap-3 rounded-lg bg-blue-50 dark:bg-blue-900/20 p-3">
            <ShieldCheck className="h-5 w-5 text-blue-600 dark:text-blue-400" />
            <span className="text-xs text-blue-700 dark:text-blue-300">
              Failsafe: Solenoid valve (NC) menutup otomatis saat daya terputus. Mode AUTO tidak membuka valve secara otomatis — Anda tetap yang membuka, sistem hanya menutupnya otomatis saat batas level air tercapai (isi berhenti di batas atas, kuras berhenti di batas bawah).
            </span>
          </div>
        </CardContent>
      </Card>

      {/* Threshold Control */}
      <div className="rounded-xl border bg-card p-6 shadow-sm mb-6">
        <h3 className="text-lg font-semibold mb-4">Batas Level Air & Kualitas</h3>
        <ThresholdControl nodeId="node1" />
      </div>

      <Card className="mb-6">
        <CardHeader>
          <CardTitle className="text-sm font-medium">Kalibrasi Sensor</CardTitle>
        </CardHeader>
        <CardContent>
          <CalibrationControl nodeId="node1" />
        </CardContent>
      </Card>

      {/* Phase 1 — Sampling pH sidestream control */}
      <Card className="mb-6">
        <CardHeader>
          <CardTitle className="text-sm font-medium flex items-center gap-2">
            <FlaskConical className="h-4 w-4 text-blue-500" />
            Kontrol Sampling pH
          </CardTitle>
        </CardHeader>
        <CardContent>
          <SamplingControl
            nodeId={waterQuality?.nodeId ?? "node1"}
            samplingMode={samplingMode}
            samplingState={samplingState}
          />
        </CardContent>
      </Card>

      {/* Phase 1 — Manual pump test */}
      <Card className="mb-6">
        <CardHeader>
          <CardTitle className="text-sm font-medium flex items-center gap-2">
            <Droplet className="h-4 w-4 text-cyan-500" />
            Tes Pompa Sampling
            <span className="text-xs font-normal text-slate-400">(mode MANUAL)</span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <PumpTestCard
            nodeId={waterQuality?.nodeId ?? "node1"}
            pumpFillStatus={pumpFillStatus}
            pumpDrainStatus={pumpDrainStatus}
            samplingMode={samplingMode}
          />
        </CardContent>
      </Card>

      {/* Phase 8 — Log Aktivitas Aktuator */}
      <ActuatorLogTable />
    </>
  );
}
