import { create } from "zustand";

interface Alert {
  id: string;
  severity: "info" | "warning" | "critical";
  message: string;
  timestamp: string;
  acknowledged: boolean;
}

interface NotificationStore {
  alerts: Alert[];
  unreadCount: number;
  addAlert: (alert: Omit<Alert, "id" | "acknowledged">) => void;
  acknowledgeAlert: (id: string) => void;
  clearAll: () => void;
}

let alertCounter = 0;

export const useNotificationStore = create<NotificationStore>((set) => ({
  alerts: [],
  unreadCount: 0,

  addAlert: (alert) => {
    const id = `alert-${++alertCounter}`;
    set((state) => ({
      alerts: [{ ...alert, id, acknowledged: false }, ...state.alerts].slice(0, 50),
      unreadCount: state.unreadCount + 1,
    }));
  },

  acknowledgeAlert: (id) =>
    set((state) => ({
      alerts: state.alerts.map((a) =>
        a.id === id ? { ...a, acknowledged: true } : a
      ),
      unreadCount: Math.max(0, state.unreadCount - 1),
    })),

  clearAll: () => set({ alerts: [], unreadCount: 0 }),
}));
