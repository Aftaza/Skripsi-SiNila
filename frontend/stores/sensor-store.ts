import { create } from 'zustand';
import type { WaterQualityReading, FeedingLog, AppetiteLog, LeftoverLog } from '@/types/sensor';

type NodeId = 1 | 2 | 3;

interface NodeInfo {
  status: 'online' | 'offline';
  lastSeen: string;
}

interface SensorStore {
  waterQuality: WaterQualityReading | null;
  waterQualityHistory: WaterQualityReading[];
  feeding: FeedingLog | null;
  feedingHistory: FeedingLog[];
  appetite: AppetiteLog | null;
  appetiteHistory: AppetiteLog[];
  leftover: LeftoverLog | null;
  leftoverHistory: LeftoverLog[];
  nodes: Record<NodeId, NodeInfo>;
  updateWaterQuality: (data: WaterQualityReading) => void;
  updateFeeding: (data: FeedingLog) => void;
  updateAppetite: (data: AppetiteLog) => void;
  updateLeftover: (data: LeftoverLog) => void;
  updateNodeStatus: (nodeId: NodeId, status: 'online' | 'offline', lastSeen: string) => void;
}

export const useSensorStore = create<SensorStore>((set) => ({
  waterQuality: null,
  waterQualityHistory: [],
  feeding: null,
  feedingHistory: [],
  appetite: null,
  appetiteHistory: [],
  leftover: null,
  leftoverHistory: [],
  nodes: {
    1: { status: 'offline', lastSeen: '' },
    2: { status: 'offline', lastSeen: '' },
    3: { status: 'offline', lastSeen: '' },
  },
  updateWaterQuality: (data) =>
    set((s) => ({
      waterQuality: data,
      waterQualityHistory: [data, ...s.waterQualityHistory].slice(0, 500),
    })),
  // `feeding` = status terkini (level tangki, jadwal) — selalu diperbarui, termasuk
  // dari heartbeat. `feedingHistory` = log pemberian pakan, jadi HANYA menerima baris
  // yang benar-benar dispense (feedEvent non-null). Tanpa pemisahan ini setiap
  // heartbeat 30 detik muncul sebagai "sesi pakan", dan di mode polling baris DB yang
  // sama ditambahkan berulang tiap 10 detik — karena itu id-nya juga di-dedupe.
  updateFeeding: (data) =>
    set((s) => ({
      feeding: data,
      feedingHistory:
        data.feedEvent == null || s.feedingHistory.some((f) => f.id === data.id)
          ? s.feedingHistory
          : [data, ...s.feedingHistory].slice(0, 500),
    })),
  updateAppetite: (data) =>
    set((s) => ({
      appetite: data,
      appetiteHistory: [data, ...s.appetiteHistory].slice(0, 200),
    })),
  updateLeftover: (data) =>
    set((s) => ({
      leftover: data,
      leftoverHistory: [data, ...s.leftoverHistory].slice(0, 200),
    })),
  updateNodeStatus: (nodeId, status, lastSeen) =>
    set((s) => ({
      nodes: { ...s.nodes, [nodeId]: { status, lastSeen } },
    })),
}));
