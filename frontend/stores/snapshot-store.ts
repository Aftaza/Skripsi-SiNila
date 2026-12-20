import { create } from 'zustand';
import type { Snapshot } from '@/types/snapshot';

interface CollectionProgress {
  sessionId: string;
  target: number;
  collected: number;
}

interface SnapshotStore {
  snapshots: Snapshot[];
  latest: Snapshot | null;
  collectionProgress: CollectionProgress | null;
  addSnapshot: (s: Snapshot) => void;
  setSnapshots: (list: Snapshot[]) => void;
  setCollectionProgress: (progress: CollectionProgress | null) => void;
  incrementCollection: () => void;
  reset: () => void;
}

export const useSnapshotStore = create<SnapshotStore>((set) => ({
  snapshots: [],
  latest: null,
  collectionProgress: null,
  // Tanpa cap: galeri memuat SEMUA foto (item = metadata kecil, ribuan aman).
  // slice(0,500) lama memotong galeri saat frame baru masuk via WS.
  addSnapshot: (s) =>
    set((state) => ({
      snapshots: [s, ...state.snapshots],
      latest: s,
    })),
  setSnapshots: (list) =>
    set({ snapshots: list, latest: list[0] ?? null }),
  setCollectionProgress: (progress) => set({ collectionProgress: progress }),
  incrementCollection: () =>
    set((state) => {
      if (!state.collectionProgress) return state;
      const collected = state.collectionProgress.collected + 1;
      const isDone = collected >= state.collectionProgress.target;
      return {
        collectionProgress: isDone
          ? null
          : { ...state.collectionProgress, collected },
      };
    }),
  reset: () => set({ snapshots: [], latest: null, collectionProgress: null }),
}));
