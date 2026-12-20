"use client";

import { useState } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { Gauge, SlidersHorizontal, Database, BrainCircuit } from "lucide-react";
import { TabButton } from "@/components/features/water-quality/shared";
import { RingkasanTab } from "@/components/features/water-quality/ringkasan-tab";
import { KontrolTab } from "@/components/features/water-quality/kontrol-tab";
import { InferensiTab } from "@/components/features/water-quality/inferensi-tab";
import { RawDataTable } from "@/components/features/water-quality/raw-data-table";
import { DrainNotification } from "@/components/features/water-quality/drain-notification";

// ─── PAGE ────────────────────────────────────────────────────────────────────

type WaterQualityTab = "ringkasan" | "kontrol" | "inferensi" | "data-mentah";

export default function WaterQualityPage() {
  const [activeTab, setActiveTab] = useState<WaterQualityTab>("ringkasan");

  function goToKontrol() {
    setActiveTab("kontrol");
    // Kontrol Valve hidup di KontrolTab — beri waktu render sebelum scroll.
    setTimeout(() => {
      document.getElementById("kontrol-valve")?.scrollIntoView({ behavior: "smooth" });
    }, 100);
  }

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Kualitas Air"
        description="Pemantauan kualitas air real-time"
      />

      <div className="flex gap-2 mb-6 bg-slate-100 dark:bg-slate-800 p-1.5 rounded-xl w-fit">
        <TabButton active={activeTab === "ringkasan"} onClick={() => setActiveTab("ringkasan")}>
          <span className="flex items-center gap-2">
            <Gauge className="h-4 w-4" />
            Ringkasan
          </span>
        </TabButton>
        <TabButton active={activeTab === "kontrol"} onClick={() => setActiveTab("kontrol")}>
          <span className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4" />
            Kontrol
          </span>
        </TabButton>
        <TabButton active={activeTab === "inferensi"} onClick={() => setActiveTab("inferensi")}>
          <span className="flex items-center gap-2">
            <BrainCircuit className="h-4 w-4" />
            Inferensi
          </span>
        </TabButton>
        <TabButton active={activeTab === "data-mentah"} onClick={() => setActiveTab("data-mentah")}>
          <span className="flex items-center gap-2">
            <Database className="h-4 w-4" />
            Data Mentah
          </span>
        </TabButton>
      </div>

      {activeTab === "ringkasan" ? (
        <RingkasanTab />
      ) : activeTab === "kontrol" ? (
        <KontrolTab />
      ) : activeTab === "inferensi" ? (
        <InferensiTab />
      ) : (
        <RawDataTable nodeId="node1" />
      )}

      <DrainNotification onNavigateToKontrol={goToKontrol} />
    </div>
  );
}
