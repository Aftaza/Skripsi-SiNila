import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/**
 * Merge Tailwind CSS classes with proper conflict resolution.
 * Combines clsx for conditional classes with tailwind-merge for deduplication.
 */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Backend mengirim URL snapshot absolut (BACKEND_PUBLIC_URL, mis. http://localhost),
 * yang salah alamat bila dashboard dibuka dari perangkat lain. Path /uploads/...
 * dijadikan relatif agar lewat rewrite /uploads di next.config.ts.
 */
export function uploadsUrl(url: string): string {
  try {
    const u = new URL(url);
    return u.pathname.startsWith("/uploads/") ? u.pathname + u.search : url;
  } catch {
    return url; // sudah relatif
  }
}

/**
 * Get status color class based on sensor value against thresholds.
 */
export function getStatusColor(
  value: number,
  thresholds: { safe: [number, number]; warning: [number, number]; }
): "safe" | "warning" | "critical" {
  const { safe, warning } = thresholds;
  if (value >= safe[0] && value <= safe[1]) return "safe";
  if (value >= warning[0] && value <= warning[1]) return "warning";
  return "critical";
}

/**
 * Clamp a number between min and max.
 */
export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/**
 * Generate a random number between min and max (inclusive).
 * Useful for mock data generation.
 */
export function randomBetween(min: number, max: number, decimals = 2): number {
  const value = Math.random() * (max - min) + min;
  return Number(value.toFixed(decimals));
}
