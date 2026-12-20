import type { ApiResponse, PaginatedResponse, QueryParams } from '@/types/api';
import type { User } from '@/types/auth';
import type { WaterQualityReading, FeedingLog, AppetiteLog, LeftoverLog, CalibrationData, CalibrationUpdatePayload, WaterClarityReading, ClaritySettings, FeedingSession, ClaritySchedule, DrainRecommendation, FeedingSettings, AppetiteBurst, AppetiteSweepRequest, AppetiteSweepResponse, ThresholdData, ActuatorTransition } from '@/types/sensor';
import type { Snapshot } from '@/types/snapshot';
import type { CycleDto, SampleDto, MortalityDto, FcrMetrics, CycleComparison } from '@/types/fcr';

const BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost/api';

function getToken(): string | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(/(?:^|;\s*)sinila_auth_token=([^;]*)/);
  return match ? decodeURIComponent(match[1]) : null;
}

function buildQuery(params?: QueryParams): string {
  if (!params) return '';
  const q = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v != null) q.append(k, String(v));
  });
  const s = q.toString();
  return s ? `?${s}` : '';
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`${BASE_URL}${path}`, { ...options, headers });
  if (res.status === 401) {
    if (typeof window !== 'undefined') {
      // Clear auth state so middleware doesn't redirect /login back to /
      document.cookie = 'sinila_auth_token=; path=/; max-age=0';
      localStorage.removeItem('sinila_user');
      window.location.replace('/login');
    }
    throw new Error('Unauthorized');
  }
  const json = await res.json();
  if (!res.ok) throw new Error((json as { error?: { message?: string } })?.error?.message ?? 'Request failed');
  return json as T;
}

export interface NodeStatus {
  nodeId: string;
  status: 'online' | 'offline';
  recordedAt: string;
}

export interface ScheduleEntry {
  hour: number;
  minute: number;
}

export interface SystemSettings {
  id: number;
  feedMaxDistanceCm: number;
  updatedAt: string;
}

// ── Phase 5: runtime toggles for CV model inference (kontrak §1) ──────────
export interface InferenceSettings {
  clarity:  { enabled: boolean; envEnabled: boolean };
  leftover: { enabled: boolean; envEnabled: boolean };
}

/**
 * Satu baris Log Inferensi gabungan. `value` sengaja tidak dinamai "probabilitas":
 * `unit` menentukan artinya — confidence (appetite), p_bersih (clarity), atau
 * coverage_percent (leftover, persentase LUAS AREA, bukan probabilitas).
 */
export interface InferenceLogEntry {
  id: string;
  kind: 'appetite' | 'clarity' | 'leftover';
  nodeId: string;
  recordedAt: string;
  result: string;
  value: number | null;
  unit: 'confidence' | 'p_bersih' | 'coverage_percent';
  source: 'edge' | 'backend';
}

export interface SnapshotInference {
  clarity: {
    status:       'BERSIH' | 'KERUH';
    clarityIndex: number | null;
    metrics:      Record<string, unknown> | null;
    recordedAt:   string;
  } | null;
  leftover: {
    detected:         boolean;
    coveragePercent:  number;
    metrics:          Record<string, unknown> | null;
    recordedAt:       string;
  } | null;
}

export const api = {
  auth: {
    async login(email: string, password: string): Promise<{ token: string; user: User }> {
      const res = await request<ApiResponse<{ token: string; user: User }>>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      return res.data;
    },
    async register(email: string, password: string): Promise<User> {
      const res = await request<ApiResponse<User>>('/auth/register', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      return res.data;
    },
  },
  telemetry: {
    getWaterQuality: (p?: QueryParams): Promise<PaginatedResponse<WaterQualityReading>> =>
      request(`/telemetry/water-quality${buildQuery(p)}`),
    getLatestWaterQuality: (nodeId: string): Promise<ApiResponse<WaterQualityReading>> =>
      request(`/telemetry/water-quality/${nodeId}`),
    /** Returns a URL string for use as <a href> — no fetch, auth token embedded from cookie. */
    exportWaterQualityCsv: (params: { nodeId?: string; startDate: string; endDate: string }): string => {
      const token = typeof document !== 'undefined'
        ? (document.cookie.match(/(?:^|;\s*)sinila_auth_token=([^;]*)/)?.[1] ?? '')
        : '';
      const q = new URLSearchParams();
      if (params.nodeId) q.append('nodeId', params.nodeId);
      q.append('startDate', params.startDate);
      q.append('endDate', params.endDate);
      if (token) q.append('token', token);
      return `${BASE_URL}/telemetry/water-quality/export?${q.toString()}`;
    },
    getFeeding: (p?: QueryParams): Promise<PaginatedResponse<FeedingLog>> =>
      request(`/telemetry/feeding${buildQuery(p)}`),
    getLatestFeeding: (nodeId: string): Promise<ApiResponse<FeedingLog>> =>
      request(`/telemetry/feeding/${nodeId}`),
    getAppetite: (p?: QueryParams): Promise<PaginatedResponse<AppetiteLog>> =>
      request(`/telemetry/appetite${buildQuery(p)}`),
    getLatestAppetite: (nodeId: string): Promise<ApiResponse<AppetiteLog>> =>
      request(`/telemetry/appetite/${nodeId}`),
    getLeftover: (p?: QueryParams): Promise<PaginatedResponse<LeftoverLog>> =>
      request(`/telemetry/leftover${buildQuery(p)}`),
    getLatestLeftover: (nodeId: string): Promise<ApiResponse<LeftoverLog>> =>
      request(`/telemetry/leftover/${nodeId}`),
    getNodeStatus: (p?: QueryParams): Promise<PaginatedResponse<NodeStatus>> =>
      request(`/telemetry/node-status${buildQuery(p)}`),
    getInferenceLog: (p?: QueryParams): Promise<PaginatedResponse<InferenceLogEntry>> =>
      request(`/telemetry/inference${buildQuery(p)}`),
    /** Phase 8 — log aktuator turunan riwayat state (LAG), bukan command log (kontrak §2.2). */
    getActuatorLog: (p?: QueryParams): Promise<PaginatedResponse<ActuatorTransition>> =>
      request(`/telemetry/actuator-log${buildQuery(p)}`),
  },
  feedingSessions: {
    /** Phase 4 — riwayat sesi pakan adaptif (kontrak §2.3 PLAN Phase 4). */
    getAll: (p?: QueryParams): Promise<PaginatedResponse<FeedingSession>> =>
      request(`/feeding-session${buildQuery(p)}`),
  },
  snapshots: {
    getAll: (p?: QueryParams): Promise<PaginatedResponse<Snapshot>> =>
      request(`/snapshot${buildQuery(p)}`),
    /** Returns a URL string for use as <a href> — no fetch, auth token embedded from cookie. */
    downloadZip: (params?: { nodeId?: string; startDate?: string; endDate?: string }): string => {
      const token = typeof document !== 'undefined'
        ? (document.cookie.match(/(?:^|;\s*)sinila_auth_token=([^;]*)/)?.[1] ?? '')
        : '';
      const q = new URLSearchParams();
      if (params?.nodeId) q.append('nodeId', params.nodeId);
      if (params?.startDate) q.append('startDate', params.startDate);
      if (params?.endDate) q.append('endDate', params.endDate);
      if (token) q.append('token', token);
      const qs = q.toString();
      return `${BASE_URL}/snapshot/download-zip${qs ? `?${qs}` : ''}`;
    },
    /** Phase 5 — lazy fetch model inference results tied to a snapshot (kontrak §1). */
    getInference: (filename: string): Promise<ApiResponse<SnapshotInference>> =>
      request(`/snapshot/${filename}/inference`),
  },
  control: {
    valve: (nodeId: string, openIsi: boolean, openKuras: boolean): Promise<void> =>
      request('/control/valve', { method: 'POST', body: JSON.stringify({ nodeId, open_isi: openIsi, open_kuras: openKuras }) }),
    mode: (nodeId: string, mode: 'AUTO' | 'MANUAL'): Promise<void> =>
      request('/control/mode', { method: 'POST', body: JSON.stringify({ nodeId, mode }) }),
    feedingOverride: (nodeId: string, override: boolean, reason?: string): Promise<void> =>
      request('/control/feeding/override', { method: 'POST', body: JSON.stringify({ nodeId, override, reason }) }),
    // B3 fix: dedicated endpoint for manual feed
    feedingManual: (nodeId: string): Promise<void> =>
      request('/control/feeding/manual', { method: 'POST', body: JSON.stringify({ nodeId }) }),
    // B2 fix: snake_case field names
    feedingDuration: (durationSeconds: number, sessionId?: string): Promise<void> =>
      request('/control/feeding/duration', { method: 'POST', body: JSON.stringify({ duration_seconds: durationSeconds, session_id: sessionId }) }),
    feedingAngle: (dispenseAngle: number): Promise<void> =>
      request('/control/feeding/angle', { method: 'POST', body: JSON.stringify({ dispense_angle: dispenseAngle }) }),
    feedingSchedule: (enabled: boolean): Promise<void> =>
      request('/control/feeding/schedule', { method: 'POST', body: JSON.stringify({ enabled }) }),
    /** Phase 4 — mulai/hentikan sesi pakan adaptif (kontrak §2.3 PLAN Phase 4). */
    startFeedingSession: (nodeId?: string): Promise<ApiResponse<{ sessionId: string }>> =>
      request('/control/feeding-session/start', { method: 'POST', body: JSON.stringify({ nodeId }) }),
    stopFeedingSession: (): Promise<void> =>
      request('/control/feeding-session/stop', { method: 'POST' }),
    // B1 fix: snake_case field names
    cameraPanTilt: (panAngle: number, tiltAngle: number): Promise<void> =>
      request('/control/camera/pantilt', { method: 'POST', body: JSON.stringify({ pan_angle: panAngle, tilt_angle: tiltAngle }) }),
    requestSnapshot: (nodeId: string, sessionId?: string): Promise<void> =>
      request('/control/vision/snapshot', { method: 'POST', body: JSON.stringify({ nodeId, session_id: sessionId }) }),
    threshold: (
      nodeId: string,
      thresholds: {
        batas_atas:       number;
        batas_bawah:      number;
        batas_nh3:        number;
        batas_kotor:      number;
        batas_bersih:     number;
        timeout_isi_ms:   number;
        timeout_kuras_ms: number;
      }
    ): Promise<void> =>
      request('/control/threshold', { method: 'POST', body: JSON.stringify({ nodeId, ...thresholds }) }),
    /** Phase 8 — baca batas + timeout node1 saat mount (kontrak §2.2). */
    getThreshold: (nodeId: string): Promise<ApiResponse<ThresholdData>> =>
      request(`/control/threshold/${nodeId}`),
    /** Phase 8 — mulai/batalkan sequence kuras→isi otomatis (kontrak §2.2). Hanya dihormati bila mode AUTO. */
    node1AutoDrain: (start: boolean): Promise<void> =>
      request('/control/node1/auto-drain', { method: 'POST', body: JSON.stringify({ start }) }),
    getSettings: (): Promise<ApiResponse<SystemSettings>> =>
      request('/control/settings'),
    updateSettings: (feedMaxDistanceCm: number): Promise<ApiResponse<SystemSettings>> =>
      request('/control/settings', { method: 'PUT', body: JSON.stringify({ feedMaxDistanceCm }) }),
    getSchedule: (): Promise<ApiResponse<ScheduleEntry[]>> =>
      request('/control/schedule'),
    updateSchedule: (schedules: ScheduleEntry[]): Promise<ApiResponse<ScheduleEntry[]>> =>
      request('/control/schedule', { method: 'PUT', body: JSON.stringify({ schedules }) }),
    /** Toggle IR LED on Node 3 camera — called before/after snapshot sequences. */
    irLed: (enabled: boolean): Promise<void> =>
      request('/control/vision/ir-led', { method: 'POST', body: JSON.stringify({ enabled }) }),
    /** Start automated batch dataset collection on Node 3. */
    startDatasetCollection: (count: number, intervalMs: number, sessionId: string): Promise<void> =>
      request('/control/vision/dataset', { method: 'POST', body: JSON.stringify({ count, intervalMs, sessionId }) }),
    /** Phase 1 — configure Node1 pH sidestream sampling cycle timing. */
    node1Sampling: (body: {
      samplesPerDay?: number;
      rinseMs?: number;
      fillMs?: number;
      settleMs?: number;
      readMaxMs?: number;
      drainMs?: number;
      intervalMs?: number;
    }): Promise<void> =>
      request('/control/node1/sampling', { method: 'POST', body: JSON.stringify(body) }),
    /** Phase 1 — manual pump test: toggle FILL/DRAIN pump, or resume AUTO sampling. */
    node1Pump: (body: { pump: 'fill' | 'drain'; on: boolean } | { resume: true }): Promise<void> =>
      request('/control/node1/pump', { method: 'POST', body: JSON.stringify(body) }),
    /** Phase 5 — trigger a manual edge burst for fish appetite inference (kontrak §1). Result arrives via MQTT cv/appetite. */
    testCvBurst: (): Promise<void> =>
      request('/control/cv/test-burst', { method: 'POST' }),
    /** Phase 6 — trigger a manual temp-only clarity burst (kontrak §1 PLAN Phase 6). */
    clarityInferenceNow: (): Promise<void> =>
      request('/control/clarity/inference-now', { method: 'POST' }),
    /** Phase 7 — trigger a manual appetite burst using current DB-stored frames/interval (kontrak §1.2). */
    appetiteBurstNow: (): Promise<void> =>
      request('/control/appetite/burst-now', { method: 'POST' }),
  },
  inferenceSettings: {
    /** Phase 5 — runtime enable/disable for clarity + leftover models (kontrak §1). */
    get: (): Promise<ApiResponse<InferenceSettings>> =>
      request('/settings/inference'),
    update: (body: { clarityEnabled?: boolean; leftoverEnabled?: boolean }): Promise<ApiResponse<InferenceSettings>> =>
      request('/settings/inference', { method: 'PUT', body: JSON.stringify(body) }),
  },
  waterClarity: {
    /** Phase 2 — latest water clarity reading from Node3 camera analysis. */
    getLatest: (nodeId = 'node3'): Promise<ApiResponse<WaterClarityReading | null>> =>
      request(`/water-clarity/latest?nodeId=${nodeId}`),
    /** Phase 2 — paginated water clarity history. */
    getHistory: (params: { nodeId?: string; page?: number; limit?: number } = {}): Promise<PaginatedResponse<WaterClarityReading>> => {
      const q = new URLSearchParams();
      if (params.nodeId) q.set('nodeId', params.nodeId);
      if (params.page)   q.set('page', String(params.page));
      if (params.limit)  q.set('limit', String(params.limit));
      return request(`/water-clarity/history?${q.toString()}`);
    },
    /** Phase 6 — today's (WIB) drain recommendation from clarity dominance (kontrak §1). */
    getDrainRecommendation: (): Promise<ApiResponse<DrainRecommendation>> =>
      request('/water-clarity/drain-recommendation'),
    /** Phase 6 — acknowledge today's drain recommendation (kontrak §1). */
    ackDrainRecommendation: (status: 'drained' | 'false_positive'): Promise<ApiResponse<DrainRecommendation>> =>
      request('/water-clarity/drain-recommendation/ack', { method: 'POST', body: JSON.stringify({ status }) }),
  },
  claritySchedule: {
    /** Phase 6 — clarity snapshot schedule (kontrak §1). */
    get: (): Promise<ApiResponse<ClaritySchedule>> =>
      request('/clarity-schedule'),
    update: (body: ClaritySchedule): Promise<ApiResponse<ClaritySchedule>> =>
      request('/clarity-schedule', { method: 'PUT', body: JSON.stringify(body) }),
  },
  calibration: {
    get: (nodeId: string): Promise<ApiResponse<CalibrationData>> =>
      request(`/calibration/${nodeId}`),
    update: (nodeId: string, data: CalibrationUpdatePayload): Promise<ApiResponse<CalibrationData>> =>
      request(`/calibration/${nodeId}`, {
        method: 'POST',
        body: JSON.stringify(data),
      }),
  },
  feedingSettings: {
    /** Phase 7 — ambang appetite/leftover/loop adaptif, dipindah dari firmware/env ke DB (kontrak §1.1). */
    get: (): Promise<ApiResponse<FeedingSettings>> =>
      request('/feeding-settings'),
    update: (body: Partial<FeedingSettings>): Promise<ApiResponse<FeedingSettings>> =>
      request('/feeding-settings', { method: 'PUT', body: JSON.stringify(body) }),
  },
  appetite: {
    /** Phase 7 — riwayat burst appetite + probs mentah per frame, untuk kalibrasi (kontrak §1.2). */
    bursts: (params: { page?: number; limit?: number; labeled?: boolean } = {}): Promise<PaginatedResponse<AppetiteBurst>> => {
      const q = new URLSearchParams();
      if (params.page)  q.set('page', String(params.page));
      if (params.limit) q.set('limit', String(params.limit));
      if (params.labeled != null) q.set('labeled', String(params.labeled));
      const qs = q.toString();
      return request(`/appetite/bursts${qs ? `?${qs}` : ''}`);
    },
    label: (id: string, label: 'TINGGI' | 'SEDANG' | 'RENDAH' | null): Promise<ApiResponse<AppetiteBurst>> =>
      request(`/appetite/bursts/${id}/label`, { method: 'PUT', body: JSON.stringify({ label }) }),
    sweep: (body?: AppetiteSweepRequest): Promise<ApiResponse<AppetiteSweepResponse>> =>
      request('/appetite/sweep', { method: 'POST', body: JSON.stringify(body ?? {}) }),
  },
  cycles: {
    /** Siklus budidaya — pengganti FcrProfile di localStorage (kontrak /api/cycles). */
    getAll: (): Promise<ApiResponse<CycleDto[]>> => request('/cycles'),
    create: (body: {
      name: string;
      fishType: 'nila' | 'lele';
      mode: 'baseline' | 'adaptive';
      seedCount: number;
      initialWeightG: number;
      targetFcr: number;
      feedingRatePercent: number;
      startedAt: string;
      notes?: string | null;
    }): Promise<ApiResponse<CycleDto>> =>
      request('/cycles', { method: 'POST', body: JSON.stringify(body) }),
    getActive: (): Promise<ApiResponse<CycleDto | null>> => request('/cycles/active'),
    close: (id: string, endedAt?: string): Promise<ApiResponse<CycleDto>> =>
      request(`/cycles/${id}/close`, { method: 'PATCH', body: JSON.stringify({ endedAt }) }),
    getSamples: (id: string): Promise<ApiResponse<SampleDto[]>> => request(`/cycles/${id}/samples`),
    addSample: (id: string, body: { sampledAt: string; fishCount: number; totalWeightG: number; note?: string | null }): Promise<ApiResponse<SampleDto>> =>
      request(`/cycles/${id}/samples`, { method: 'POST', body: JSON.stringify(body) }),
    deleteSample: (id: string, sampleId: string): Promise<void> =>
      request(`/cycles/${id}/samples/${sampleId}`, { method: 'DELETE' }),
    getMortality: (id: string): Promise<ApiResponse<MortalityDto[]>> => request(`/cycles/${id}/mortality`),
    addMortality: (id: string, body: { recordedAt: string; deadCount: number; avgWeightG?: number | null; cause?: string | null }): Promise<ApiResponse<MortalityDto>> =>
      request(`/cycles/${id}/mortality`, { method: 'POST', body: JSON.stringify(body) }),
    getFcr: (id: string): Promise<ApiResponse<FcrMetrics>> => request(`/cycles/${id}/fcr`),
    getComparison: (): Promise<ApiResponse<CycleComparison[]>> => request('/cycles/comparison'),
  },
};
