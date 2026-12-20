-- Phase 9: analitik FCR — siklus budidaya, sampling biomassa, mortalitas,
-- kalibrasi dispenser di DB, dan baseline kontrafaktual.

-- AlterTable: pembilang FCR, dibekukan saat insert
ALTER TABLE "feeding_logs" ADD COLUMN     "feed_grams" DOUBLE PRECISION;

-- AlterTable: kalibrasi dispenser pindah dari localStorage ke DB
ALTER TABLE "system_settings" ADD COLUMN     "feed_gram_per_second" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "feed_calibrated_at" TIMESTAMP(3);

-- AlterTable: baseline kontrafaktual per sesi
ALTER TABLE "feeding_sessions" ADD COLUMN     "cycle_id" UUID,
ADD COLUMN     "baseline_doses" INTEGER,
ADD COLUMN     "baseline_grams" DOUBLE PRECISION;

-- CreateTable
CREATE TABLE "cultivation_cycles" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v4(),
    "name" TEXT NOT NULL,
    "fish_type" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "seed_count" INTEGER NOT NULL,
    "initial_weight_g" DOUBLE PRECISION NOT NULL,
    "target_fcr" DOUBLE PRECISION NOT NULL DEFAULT 1.4,
    "feeding_rate_percent" DOUBLE PRECISION NOT NULL DEFAULT 5,
    "started_at" TIMESTAMP(3) NOT NULL,
    "ended_at" TIMESTAMP(3),
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cultivation_cycles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "biomass_samples" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v4(),
    "cycle_id" UUID NOT NULL,
    "sampled_at" TIMESTAMP(3) NOT NULL,
    "fish_count" INTEGER NOT NULL,
    "total_weight_g" DOUBLE PRECISION NOT NULL,
    "note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "biomass_samples_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mortality_logs" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v4(),
    "cycle_id" UUID NOT NULL,
    "recorded_at" TIMESTAMP(3) NOT NULL,
    "dead_count" INTEGER NOT NULL,
    "avg_weight_g" DOUBLE PRECISION,
    "cause" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mortality_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "idx_cultivation_cycle_started_at" ON "cultivation_cycles"("started_at");
CREATE INDEX "idx_biomass_sample_cycle_at" ON "biomass_samples"("cycle_id", "sampled_at");
CREATE INDEX "idx_mortality_cycle_at" ON "mortality_logs"("cycle_id", "recorded_at");

-- Hanya satu siklus boleh aktif (ended_at IS NULL). Partial unique index tak
-- bisa diekspresikan di schema.prisma, jadi ditulis manual di sini.
CREATE UNIQUE INDEX "one_active_cultivation_cycle"
  ON "cultivation_cycles" ((ended_at IS NULL)) WHERE "ended_at" IS NULL;

-- AddForeignKey
ALTER TABLE "biomass_samples" ADD CONSTRAINT "biomass_samples_cycle_id_fkey"
  FOREIGN KEY ("cycle_id") REFERENCES "cultivation_cycles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "mortality_logs" ADD CONSTRAINT "mortality_logs_cycle_id_fkey"
  FOREIGN KEY ("cycle_id") REFERENCES "cultivation_cycles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
