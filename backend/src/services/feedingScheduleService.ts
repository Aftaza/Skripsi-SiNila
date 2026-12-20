import { FeedingScheduleRepository } from '../repositories/FeedingScheduleRepository';
import { MqttService } from './mqttService';

export class FeedingScheduleService {
  constructor(
    private readonly scheduleRepo: FeedingScheduleRepository,
    private readonly mqttService: MqttService,
  ) {}

  async getSchedules() {
    return this.scheduleRepo.findAll();
  }

  async replaceSchedules(schedules: { hour: number; minute: number }[]) {
    await this.scheduleRepo.replaceAll(schedules);
    this.mqttService.publishScheduleTimesCommand(schedules);
    return this.scheduleRepo.findAll();
  }
}
