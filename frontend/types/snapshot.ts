export interface Snapshot {
  snapshotId: string;
  sessionId?: string;
  filename: string;
  uploadedAt: string;
  mode: 'DAY' | 'NIGHT';
  trigger: 'manual' | 'pre_feeding' | 'post_feeding';
  url: string;
  phValue?: number;
  temperatureValue?: number;
}
