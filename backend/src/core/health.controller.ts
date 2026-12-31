import {
  Controller,
  Get,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';

@Controller('health')
export class HealthController {
  private readonly logger = new Logger(HealthController.name);

  constructor(private readonly db: DataSource) {}

  @Get()
  async check(): Promise<{ ok: true }> {
    try {
      await this.db.query('SELECT 1');
    } catch (error) {
      this.logger.error('Database health check failed', error);
      throw new ServiceUnavailableException(
        'Không kết nối được cơ sở dữ liệu.',
      );
    }
    return { ok: true };
  }
}
