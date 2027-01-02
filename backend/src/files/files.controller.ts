import {
  BadRequestException,
  Controller,
  Delete,
  HttpCode,
  Param,
  Post,
  UploadedFile as FormFile,
  UseFilters,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CurrentUser, type AuthUser } from '../auth/decorators.js';
import { TooLargeFilter } from '../core/too-large.filter.js';
import { uuidParam } from '../core/uuid-param.pipe.js';
import {
  FilesService,
  type Upload,
  type UploadedFile,
} from './files.service.js';

@Controller('files')
export class FilesController {
  constructor(private readonly files: FilesService) {}

  @Post()
  @UseInterceptors(FileInterceptor('file'))
  @UseFilters(new TooLargeFilter('File vượt quá 20 MB.'))
  add(
    @CurrentUser() user: AuthUser,
    @FormFile() upload?: Upload,
  ): Promise<UploadedFile> {
    if (!upload) throw new BadRequestException('Chưa chọn file.');
    return this.files.add(user.id, upload);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam) id: string,
  ): Promise<void> {
    return this.files.remove(user.id, id);
  }
}
