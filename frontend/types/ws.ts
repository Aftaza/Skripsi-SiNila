import type { WaterQualityReading, FeedingLog, AppetiteLog } from "./sensor";

export type WSMessage =
  | { type: "sensor_data"; node: 1; data: WaterQualityReading }
  | { type: "sensor_data"; node: 2; data: FeedingLog }
  | { type: "sensor_data"; node: 3; data: AppetiteLog }
  | { type: "node_status"; nodeId: number; status: "online" | "offline" }
  | { type: "alert"; severity: "info" | "warning" | "critical"; message: string; timestamp: string }
  | { type: "drain_event"; action: "started" | "completed" | "cancelled"; timestamp: string }
  | { type: "feed_event"; action: "scheduled" | "dispensed" | "overridden"; timestamp: string };

export type WSCommand =
  | { type: "request_snapshot" }
  | { type: "manual_feed" }
  | { type: "manual_drain"; action: "start" | "stop" };

export type WSConnectionState = "connecting" | "connected" | "disconnected" | "reconnecting";
