-- AlterTable
ALTER TABLE "appetite_logs" ADD COLUMN     "session_id" TEXT;

-- AlterTable
ALTER TABLE "leftover_logs" ADD COLUMN     "metrics" JSONB,
ADD COLUMN     "snapshot_filename" TEXT,
ADD COLUMN     "source" TEXT;

-- CreateTable
CREATE TABLE "feeding_sessions" (
    "id" UUID NOT NULL DEFAULT uuid_generate_v4(),
    "session_id" TEXT NOT NULL,
    "node_id" TEXT NOT NULL,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ended_at" TIMESTAMP(3),
    "dose_count" INTEGER NOT NULL DEFAULT 0,
    "total_duration_seconds" DOUBLE PRECISION,
    "stop_reason" TEXT,
    "metrics" JSONB,

    CONSTRAINT "feeding_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "feeding_sessions_session_id_key" ON "feeding_sessions"("session_id");

-- CreateIndex
CREATE INDEX "idx_feeding_session_started_at" ON "feeding_sessions"("started_at");

