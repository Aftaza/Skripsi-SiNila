import { create } from "zustand";
import type { NodeId, NodeConnectionStatus, NodeStatus } from "@/types/node";

interface NodeStore {
  nodes: Record<NodeId, NodeStatus>;
  updateNodeStatus: (nodeId: NodeId, status: NodeConnectionStatus) => void;
  updateLastSeen: (nodeId: NodeId) => void;
  reset: () => void;
}

const initialNodes: Record<NodeId, NodeStatus> = {
  1: { nodeId: 1, status: "unknown", lastSeen: null },
  2: { nodeId: 2, status: "unknown", lastSeen: null },
  3: { nodeId: 3, status: "unknown", lastSeen: null },
};

export const useNodeStore = create<NodeStore>((set) => ({
  nodes: { ...initialNodes },

  updateNodeStatus: (nodeId, status) =>
    set((state) => ({
      nodes: {
        ...state.nodes,
        [nodeId]: {
          ...state.nodes[nodeId],
          status,
          lastSeen: status === "online" ? new Date().toISOString() : state.nodes[nodeId].lastSeen,
        },
      },
    })),

  updateLastSeen: (nodeId) =>
    set((state) => ({
      nodes: {
        ...state.nodes,
        [nodeId]: {
          ...state.nodes[nodeId],
          lastSeen: new Date().toISOString(),
        },
      },
    })),

  reset: () => set({ nodes: { ...initialNodes } }),
}));
