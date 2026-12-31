import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { CurrentUser, type AuthUser } from '../auth/decorators.js';
import { uuidParam } from '../core/uuid-param.pipe.js';
import {
  AnalysisQuery,
  CreateJobDto,
  ExportQuery,
  RecordExportsDto,
  RowsQuery,
  UpdateJobDto,
} from './dto.js';
import {
  JobsService,
  type HistoryEntry,
  type Job,
  type QueuedJob,
} from './jobs.service.js';

@Controller()
export class JobsController {
  constructor(private readonly jobs: JobsService) {}

  @Get('me/jobs')
  list(
    @CurrentUser() user: AuthUser,
    @Query() { q }: RowsQuery,
  ): Promise<HistoryEntry[]> {
    return this.jobs.list(user.id, q);
  }

  @Post('jobs')
  @HttpCode(202)
  create(
    @CurrentUser() user: AuthUser,
    @Body() input: CreateJobDto,
    @Req() req: Request,
  ): Promise<QueuedJob> {
    return this.jobs.create(user, input, req.ip);
  }

  @Get('jobs/:id')
  get(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam) id: string,
  ): Promise<Job> {
    return this.jobs.get(user.id, id);
  }

  @Patch('jobs/:id')
  @HttpCode(202)
  rerun(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam) id: string,
    @Body() { rules }: UpdateJobDto,
  ): Promise<QueuedJob> {
    return this.jobs.rerun(user.id, id, rules);
  }

  @Delete('jobs/:id')
  @HttpCode(204)
  remove(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam) id: string,
    @Req() req: Request,
  ): Promise<void> {
    return this.jobs.remove(user, id, req.ip);
  }

  @Get('jobs/:id/rows')
  rows(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam) id: string,
    @Query() query: RowsQuery,
  ): Promise<object> {
    return this.jobs.rows(user.id, id, query);
  }

  @Get('jobs/:id/analysis')
  analysis(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam) id: string,
    @Query() query: AnalysisQuery,
  ): Promise<object> {
    return this.jobs.analysis(user.id, id, query);
  }

  @Get('jobs/:id/export')
  async export(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam) id: string,
    @Query() query: ExportQuery,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const { content, fileName } = await this.jobs.export(user.id, id, query);
    res.attachment(fileName);
    return new StreamableFile(content);
  }

  @Post('jobs/:id/exports')
  @HttpCode(204)
  recordExports(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam) id: string,
    @Body() { formats }: RecordExportsDto,
  ): Promise<void> {
    return this.jobs.recordExports(user.id, id, formats);
  }
}
