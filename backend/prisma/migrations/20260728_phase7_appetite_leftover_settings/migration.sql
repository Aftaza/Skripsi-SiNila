-- Phase 7: kalibrasi ambang appetite/leftover — lihat
-- docs/PLAN Tab Kontrol Appetite & Leftover - Kalibrasi Ambang (Phase 7).md §3

-- AlterTable
ALTER TABLE "appetite_logs" ADD COLUMN     "probs" DOUBLE PRECISION[],
ADD COLUMN     "frames" INTEGER,
ADD COLUMN     "edge_tau" DOUBLE PRECISION,
ADD COLUMN     "label" TEXT,
ADD COLUMN     "labeled_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "system_settings" ADD COLUMN     "appetite_tau" DOUBLE PRECISION NOT NULL DEFAULT 0.30,
ADD COLUMN     "appetite_freq_high" DOUBLE PRECISION NOT NULL DEFAULT 0.60,
ADD COLUMN     "appetite_freq_med" DOUBLE PRECISION NOT NULL DEFAULT 0.30,
ADD COLUMN     "appetite_frames" INTEGER NOT NULL DEFAULT 180,
ADD COLUMN     "appetite_interval_ms" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "leftover_cell_threshold" DOUBLE PRECISION NOT NULL DEFAULT 0.8,
ADD COLUMN     "leftover_coverage_min" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "adaptive_feeding_enabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "feed_dose_duration_s" INTEGER NOT NULL DEFAULT 3,
ADD COLUMN     "feed_max_doses" INTEGER NOT NULL DEFAULT 5,
ADD COLUMN     "feed_dose_gap_s" INTEGER NOT NULL DEFAULT 120;
