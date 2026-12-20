/**
 * Application route paths.
 */
export const ROUTES = {
  LOGIN: "/login",
  DASHBOARD: "/",
  WATER_QUALITY: "/water-quality",
  FEEDER: "/feeder",
  VISION: "/vision",
  SYSTEM: "/system",
  ANALYTICS: "/analytics",
  SETTINGS: "/settings",
} as const;

/**
 * Sensor parameter configuration with thresholds and display metadata.
 */
export interface SensorConfig {
  key: string;
  label: string;
  unit: string;
  decimals: number;
  safe: [number, number];
  warning: [number, number];
  min: number;
  max: number;
  icon: string; // Lucide icon name
}

export const SENSOR_PARAMS: Record<string, SensorConfig> = {
  ph: {
    key: "ph",
    label: "pH Level",
    unit: "",
    decimals: 1,
    safe: [6.5, 8.0],
    warning: [6.0, 8.5],
    min: 0,
    max: 14,
    icon: "Droplets",
  },
  temperature: {
    key: "temperature",
    label: "Temperature",
    unit: "°C",
    decimals: 1,
    safe: [25, 30],
    warning: [22, 33],
    min: 15,
    max: 40,
    icon: "Thermometer",
  },
  ammonia: {
    key: "ammonia",
    label: "Ammonia",
    unit: "ppm",
    decimals: 2,
    safe: [0, 0.5],
    warning: [0, 1.0],
    min: 0,
    max: 5,
    icon: "Wind",
  },
  turbidity: {
    key: "turbidity",
    label: "Turbidity",
    unit: "NTU",
    decimals: 0,
    safe: [0, 50],
    warning: [0, 100],
    min: 0,
    max: 200,
    icon: "Eye",
  },
  waterLevel: {
    key: "waterLevel",
    label: "Water Level",
    unit: "cm",
    decimals: 0,
    safe: [70, 90],
    warning: [60, 95],
    min: 0,
    max: 120,
    icon: "Waves",
  },
  feedLevel: {
    key: "feedLevel",
    label: "Feed Level",
    unit: "%",
    decimals: 0,
    safe: [30, 100],
    warning: [10, 100],
    min: 0,
    max: 100,
    icon: "Container",
  },
} as const;

/**
 * Node metadata for display.
 */
export const NODE_INFO = {
  1: {
    id: 1,
    name: "Water Quality",
    description: "Water quality monitoring + ML inference",
    icon: "Droplets",
  },
  2: {
    id: 2,
    name: "Auto-Feeder",
    description: "Automated fish feeding system",
    icon: "UtensilsCrossed",
  },
  3: {
    id: 3,
    name: "Edge Vision",
    description: "Computer vision fish behavior analysis",
    icon: "Camera",
  },
} as const;

/**
 * Time range options for historical charts.
 */
export const TIME_RANGES = [
  { label: "1H", value: "1h", ms: 60 * 60 * 1000 },
  { label: "6H", value: "6h", ms: 6 * 60 * 60 * 1000 },
  { label: "24H", value: "24h", ms: 24 * 60 * 60 * 1000 },
  { label: "7D", value: "7d", ms: 7 * 24 * 60 * 60 * 1000 },
  { label: "30D", value: "30d", ms: 30 * 24 * 60 * 60 * 1000 },
] as const;

export type TimeRangeValue = (typeof TIME_RANGES)[number]["value"];

/**
 * Status color mapping for consistent UI.
 */
export const STATUS_COLORS = {
  safe: {
    bg: "bg-success-light",
    text: "text-success",
    border: "border-success",
    dot: "bg-success",
    label: "Normal",
  },
  warning: {
    bg: "bg-warning-light",
    text: "text-warning",
    border: "border-warning",
    dot: "bg-warning",
    label: "Warning",
  },
  critical: {
    bg: "bg-danger-light",
    text: "text-danger",
    border: "border-danger",
    dot: "bg-danger",
    label: "Critical",
  },
} as const;

/**
 * WebSocket reconnection settings.
 */
export const WS_CONFIG = {
  INITIAL_RETRY_DELAY: 1000,
  MAX_RETRY_DELAY: 30000,
  BACKOFF_MULTIPLIER: 2,
  MAX_RETRIES: 10,
} as const;

/**
 * Navigation items for sidebar.
 */
export const NAV_ITEMS = [
  { href: ROUTES.DASHBOARD, label: "Overview", icon: "LayoutDashboard" },
  { href: ROUTES.WATER_QUALITY, label: "Kualitas Air", icon: "Droplets" },
  { href: ROUTES.FEEDER, label: "Auto Feeder", icon: "Fish" },
  { href: ROUTES.VISION, label: "Vision & CCTV", icon: "Camera" },
  { href: ROUTES.SYSTEM, label: "Sistem", icon: "Server" },
  { href: ROUTES.ANALYTICS, label: "Analitik FCR", icon: "BarChart2" },
  { href: ROUTES.SETTINGS, label: "Pengaturan", icon: "Settings" },
] as const;
