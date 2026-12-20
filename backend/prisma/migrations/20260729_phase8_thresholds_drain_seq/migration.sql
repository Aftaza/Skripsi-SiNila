-- Phase 8: threshold node1 persisten (+ timeout kuras/isi) dan state machine
-- kuras->isi — lihat docs/PLAN Tab Kontrol Node1 - Pengurasan Otomatis, Log Aktuator
-- & Notif Minimize (Phase 8).md §4 W-BE #1, #7

-- AlterTable: log aktuator (D5) diturunkan dari water_quality_telemetry itu sendiri
-- (LAG di query), jadi kolom baru cukup drain_seq + water_level_valid, tanpa tabel baru.
ALTER TABLE "water_quality_telemetry" ADD COLUMN     "drain_seq" TEXT,
ADD COLUMN     "water_level_valid" BOOLEAN;

-- CreateTable: cermin node_calibrations (D4) — threshold + timeout dipersist di
-- backend, direpublish ke node1 saat online (mqttService.ts, blok yang sama dengan
-- restore kalibrasi).
CREATE TABLE "node_thresholds" (
    "node_id" TEXT NOT NULL,
    "batas_atas" DOUBLE PRECISION NOT NULL DEFAULT 59.0,
    "batas_bawah" DOUBLE PRECISION NOT NULL DEFAULT 50.0,
    "batas_nh3" DOUBLE PRECISION NOT NULL DEFAULT 1.5,
    "batas_kotor" INTEGER NOT NULL DEFAULT 18500,
    "batas_bersih" INTEGER NOT NULL DEFAULT 20000,
    "timeout_isi_ms" INTEGER NOT NULL DEFAULT 3600000,
    "timeout_kuras_ms" INTEGER NOT NULL DEFAULT 1800000,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "node_thresholds_pkey" PRIMARY KEY ("node_id")
);
