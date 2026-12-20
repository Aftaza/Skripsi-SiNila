import { WaterQualityRepository } from '../repositories/WaterQualityRepository';

interface QueryFilters {
  nodeId?: string;
  startDate?: string;
  endDate?: string;
  page: number;
  limit: number;
}

const EXPORT_MAX_ROWS = 50_000;

const CSV_COLUMNS: { header: string; key: string }[] = [
  { header: 'recorded_at',        key: 'recordedAt' },
  { header: 'node_id',            key: 'nodeId' },
  { header: 'mq135_adc',          key: 'mq135Adc' },
  { header: 'mq135_voltage',      key: 'mq135Voltage' },
  { header: 'mq135_rs',           key: 'mq135Rs' },
  { header: 'mq135_ratio',        key: 'mq135Ratio' },
  { header: 'ammonia_ppm',        key: 'ammoniaPpm' },
  { header: 'ammonia_status',     key: 'ammoniaStatus' },
  { header: 'ph_voltage',         key: 'phVoltage' },
  { header: 'ph_value',           key: 'phValue' },
  { header: 'temperature_value',  key: 'temperatureValue' },
  { header: 'box_temperature',    key: 'boxTemperature' },
  { header: 'turbidity_adc',      key: 'turbidityAdc' },
  { header: 'turbidity_voltage',  key: 'turbidityVoltage' },
  { header: 'turbidity_status',   key: 'turbidityStatus' },
  { header: 'water_level',        key: 'waterLevel' },
  { header: 'valve_isi_status',   key: 'valveIsiStatus' },
  { header: 'valve_kuras_status', key: 'valveKurasStatus' },
  { header: 'water_mode',         key: 'waterMode' },
  { header: 'status_kolam',       key: 'statusKolam' },
];

function csvEscape(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString();
  const str = String(value);
  if (/[",\n]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
  return str;
}

export class WaterQualityService {
  constructor(private readonly repository: WaterQualityRepository) {}

  async getHistory(filters: QueryFilters) {
    return this.repository.findMany(filters);
  }

  async exportCsv(filters: { nodeId?: string; startDate: string; endDate: string }): Promise<string> {
    const rows = await this.repository.findManyForExport(filters, EXPORT_MAX_ROWS);

    const lines = [CSV_COLUMNS.map((c) => c.header).join(',')];
    for (const row of rows) {
      lines.push(CSV_COLUMNS.map((c) => csvEscape((row as unknown as Record<string, unknown>)[c.key])).join(','));
    }
    return lines.join('\n');
  }

  async getLatest(nodeId: string) {
    const data = await this.repository.findLatestByNode(nodeId);
    if (!data) {
      const error = new Error(`No telemetry found for node: ${nodeId}`) as Error & { statusCode: number };
      error.statusCode = 404;
      throw error;
    }
    return data;
  }
}
