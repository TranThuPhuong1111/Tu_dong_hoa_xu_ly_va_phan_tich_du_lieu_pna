import { Module } from '@nestjs/common';
import { AdminReportsService } from './admin-reports.service.js';
import { AdminTicketsService } from './admin-tickets.service.js';
import { AdminUsersService } from './admin-users.service.js';
import { AdminController } from './admin.controller.js';

@Module({
  controllers: [AdminController],
  providers: [AdminReportsService, AdminTicketsService, AdminUsersService],
})
export class AdminModule {}
