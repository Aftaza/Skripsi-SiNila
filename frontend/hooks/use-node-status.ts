"use client";

import { useNodeStore } from "@/stores/node-store";
import { NODE_INFO } from "@/lib/constants";
import type { NodeId, NodeInfo } from "@/types/node";

/**
 * Hook to get all nodes with combined static info and runtime status.
 */
export function useNodeStatus(): NodeInfo[] {
  const nodes = useNodeStore((s) => s.nodes);

  return ([1, 2, 3] as NodeId[]).map((id) => ({
    id,
    name: NODE_INFO[id].name,
    description: NODE_INFO[id].description,
    icon: NODE_INFO[id].icon,
    status: nodes[id]?.status ?? "unknown",
    lastSeen: nodes[id]?.lastSeen ?? null,
  }));
}

/**
 * Hook to get a single node's status.
 */
export function useNodeStatusById(nodeId: NodeId) {
  const node = useNodeStore((s) => s.nodes[nodeId]);

  return {
    ...NODE_INFO[nodeId],
    status: node?.status ?? "unknown",
    lastSeen: node?.lastSeen ?? null,
  };
}
