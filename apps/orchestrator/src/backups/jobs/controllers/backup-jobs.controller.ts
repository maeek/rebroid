import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import {
  backupOptionsRequestSchema,
  createBackupJobSchema,
  type BackupEstimate,
  type BackupJob,
  type BackupOptionsRequest,
  type CreateBackupJob,
} from '@rebroid/core/contracts/backups';
import type { FastifyRequest } from 'fastify';
import { BackupJobService } from '../services/backup-job.service';

@Controller('backups')
export class BackupJobsController {
  constructor(private readonly jobs: BackupJobService) {}

  @Post('estimate')
  @HttpCode(200)
  estimate(
    @Body({ schema: backupOptionsRequestSchema }) options: BackupOptionsRequest,
  ): Promise<BackupEstimate> {
    return this.jobs.estimate(options);
  }

  /** Create a backup job. It waits for web to upload its database snapshot. */
  @Post('jobs')
  create(
    @Body({ schema: createBackupJobSchema }) dto: CreateBackupJob,
  ): Promise<BackupJob> {
    return this.jobs.create({ ...dto, options: dto.options ?? {} });
  }

  @Get('jobs')
  list(): Promise<BackupJob[]> {
    return this.jobs.list();
  }

  @Get('jobs/:id')
  get(@Param('id', new ParseUUIDPipe()) id: string): Promise<BackupJob> {
    return this.jobs.get(id);
  }

  @Put('jobs/:id/web-snapshot')
  uploadWebSnapshot(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() request: FastifyRequest,
  ): Promise<BackupJob> {
    return this.jobs.receiveWebSnapshot(id, request.raw);
  }

  /** Cancel a backup job. Its partial file is removed. */
  @Post('jobs/:id/cancel')
  @HttpCode(200)
  cancel(@Param('id', new ParseUUIDPipe()) id: string): Promise<BackupJob> {
    return this.jobs.cancel(id);
  }
}
