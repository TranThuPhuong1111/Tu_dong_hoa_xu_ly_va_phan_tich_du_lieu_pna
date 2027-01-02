import { join } from 'node:path';
import { Module } from '@nestjs/common';
import { MulterModule } from '@nestjs/platform-express';
import { INCOMING, storageDir } from '../storage/storage.service.js';
import { FilesController } from './files.controller.js';
import { FilesService } from './files.service.js';

const MAX_FILE_BYTES = 20 * 1024 * 1024;

@Module({
  imports: [
    MulterModule.registerAsync({
      useFactory: () => ({
        dest: join(storageDir(), INCOMING),
        limits: { fileSize: MAX_FILE_BYTES, files: 1, fields: 0 },
        defParamCharset: 'utf8',
      }),
    }),
  ],
  controllers: [FilesController],
  providers: [FilesService],
})
export class FilesModule {}
