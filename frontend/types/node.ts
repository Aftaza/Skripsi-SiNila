/**
 * Node connectivity status.
 */
export type NodeConnectionStatus = "online" | "offline" | "unknown";

/**
 * Node identifier (1-3 matching physical ESP32 nodes).
 */
export type NodeId = 1 | 2 | 3;

/**
 * Runtime status of an edge node.
 */
export interface NodeStatus {
  nodeId: NodeId;
  status: NodeConnectionStatus;
  lastSeen: string | null;
  uptime?: number;
  firmwareVersion?: string;
}

/**
 * Static node info combined with runtime status.
 */
export interface NodeInfo {
  id: NodeId;
  name: string;
  description: string;
  icon: string;
  status: NodeConnectionStatus;
  lastSeen: string | null;
}
