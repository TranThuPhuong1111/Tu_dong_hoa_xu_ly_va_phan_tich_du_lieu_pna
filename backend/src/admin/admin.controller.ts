import { Body, Controller, Get, Param, Patch, Req } from '@nestjs/common';
import type { Request } from 'express';
import { CurrentUser, Roles, type AuthUser } from '../auth/decorators.js';
import { uuidParam } from '../core/uuid-param.pipe.js';
import {
  AdminReportsService,
  type AdminJob,
  type AdminStats,
  type AuditEntry,
} from './admin-reports.service.js';
import {
  AdminTicketsService,
  type AdminTicket,
} from './admin-tickets.service.js';
import { AdminUsersService, type AdminUser } from './admin-users.service.js';
import { UpdateTicketDto, UpdateUserDto } from './dto.js';

@Roles('admin')
@Controller('admin')
export class AdminController {
  constructor(
    private readonly reports: AdminReportsService,
    private readonly users: AdminUsersService,
    private readonly tickets: AdminTicketsService,
  ) {}

  @Get('stats')
  stats(): Promise<AdminStats> {
    return this.reports.stats();
  }

  @Get('users')
  listUsers(): Promise<AdminUser[]> {
    return this.users.list();
  }

  @Patch('users/:id')
  updateUser(
    @CurrentUser() actor: AuthUser,
    @Param('id', uuidParam) id: string,
    @Body() change: UpdateUserDto,
    @Req() req: Request,
  ): Promise<AdminUser> {
    return this.users.update(actor, id, change, req.ip);
  }

  @Get('files')
  listFiles(): Promise<AdminJob[]> {
    return this.reports.listJobs();
  }

  @Get('tickets')
  listTickets(): Promise<AdminTicket[]> {
    return this.tickets.list();
  }

  @Patch('tickets/:id')
  updateTicket(
    @CurrentUser() actor: AuthUser,
    @Param('id', uuidParam) id: string,
    @Body() change: UpdateTicketDto,
    @Req() req: Request,
  ): Promise<AdminTicket> {
    return this.tickets.update(actor, id, change, req.ip);
  }

  @Get('audit-logs')
  listAuditLogs(): Promise<AuditEntry[]> {
    return this.reports.listAuditLogs();
  }
}
