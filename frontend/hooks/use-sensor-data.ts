'use client';
import { useSensorStore } from '@/stores/sensor-store';

export function useSensorData() {
  const waterQuality = useSensorStore((s) => s.waterQuality);
  const feeding = useSensorStore((s) => s.feeding);
  const appetite = useSensorStore((s) => s.appetite);
  const leftover = useSensorStore((s) => s.leftover);
  const nodes = useSensorStore((s) => s.nodes);
  return { waterQuality, feeding, appetite, leftover, nodes };
}
