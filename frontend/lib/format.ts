import { formatDistanceToNow, format, isValid, parseISO } from "date-fns";

/**
 * Format a sensor value with appropriate decimal places and unit.
 */
export function formatSensorValue(
  value: number | null | undefined,
  decimals = 1,
  unit = ""
): string {
  if (value === null || value === undefined) return "--";
  const formatted = value.toFixed(decimals);
  return unit ? `${formatted} ${unit}` : formatted;
}

/**
 * Format a timestamp as relative time (e.g., "2 minutes ago").
 */
export function formatRelativeTime(timestamp: string | Date): string {
  const date = typeof timestamp === "string" ? parseISO(timestamp) : timestamp;
  if (!isValid(date)) return "--";
  return formatDistanceToNow(date, { addSuffix: true });
}

/**
 * Format a timestamp as absolute time (e.g., "14:30:05").
 */
export function formatTime(timestamp: string | Date): string {
  const date = typeof timestamp === "string" ? parseISO(timestamp) : timestamp;
  if (!isValid(date)) return "--";
  return format(date, "HH:mm:ss");
}

/**
 * Format a timestamp as date + time (e.g., "Apr 15, 14:30").
 */
export function formatDateTime(timestamp: string | Date): string {
  const date = typeof timestamp === "string" ? parseISO(timestamp) : timestamp;
  if (!isValid(date)) return "--";
  return format(date, "MMM d, HH:mm");
}

/**
 * Format a timestamp as full date (e.g., "April 15, 2026").
 */
export function formatDate(timestamp: string | Date): string {
  const date = typeof timestamp === "string" ? parseISO(timestamp) : timestamp;
  if (!isValid(date)) return "--";
  return format(date, "MMMM d, yyyy");
}

/**
 * Format a confidence value as percentage (e.g., 0.85 → "85%").
 */
export function formatConfidence(confidence: number): string {
  return `${Math.round(confidence * 100)}%`;
}

/**
 * Format a percentage value (e.g., 75 → "75%").
 */
export function formatPercent(value: number): string {
  return `${Math.round(value)}%`;
}
