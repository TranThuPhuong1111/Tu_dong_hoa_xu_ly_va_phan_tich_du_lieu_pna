import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Req,
  StreamableFile,
  UploadedFile,
  UseFilters,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { CurrentUser, type AuthUser } from '../auth/decorators.js';
import { TooLargeFilter } from '../core/too-large.filter.js';
import { uuidParam } from '../core/uuid-param.pipe.js';
import { CreateTicketDto } from './dto.js';
import { TicketsService, type Ticket } from './tickets.service.js';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

@Controller('tickets')
export class TicketsController {
  constructor(private readonly tickets: TicketsService) {}

  @Post()
  @UseInterceptors(
    // Kept in memory until it has proven to be an image.
    FileInterceptor('attachment', {
      limits: { fileSize: MAX_IMAGE_BYTES, files: 1, fields: 10 },
    }),
  )
  @UseFilters(new TooLargeFilter('Ảnh vượt quá 5 MB.'))
  create(
    @CurrentUser() user: AuthUser,
    @Body() input: CreateTicketDto,
    @Req() req: Request,
    @UploadedFile() image?: { buffer: Buffer },
  ): Promise<Ticket> {
    return this.tickets.create(user, input, image?.buffer, req.ip);
  }

  @Get()
  list(@CurrentUser() user: AuthUser): Promise<Ticket[]> {
    return this.tickets.list(user.id);
  }

  @Post(':id/seen')
  @HttpCode(204)
  markSeen(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam) id: string,
  ): Promise<void> {
    return this.tickets.markSeen(user.id, id);
  }

  @Get(':id/attachment')
  async attachment(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam) id: string,
  ): Promise<StreamableFile> {
    const { content, type } = await this.tickets.attachment(user, id);
    return new StreamableFile(content, { type });
  }
}
