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
  ApiBody,
  ApiConflictResponse,
  ApiConsumes,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { FastifyRequest } from 'fastify';
import { BackupOptionsDto } from '../dto/backup-options.dto';
import {
  BackupEstimateDto,
  BackupJobDto,
  CreateBackupJobDto,
} from '../dto/backup-job.dto';
import { BackupJobService } from '../services/backup-job.service';

const webSnapshotBody = {
  schema: {
    type: 'object',
    required: ['database', 'webSchemaVersion'],
    properties: {
      database: { type: 'string', format: 'binary' },
      icons: {
        type: 'array',
        items: { type: 'string', format: 'binary' },
        description: 'Device icon files, each named by its filename.',
      },
      mfaKey: { type: 'string' },
      webSchemaVersion: { type: 'integer', minimum: 1 },
    },
  },
};

@ApiTags('backups')
@Controller('backups')
export class BackupJobsController {
  constructor(private readonly jobs: BackupJobService) {}

  @Post('estimate')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Estimate the size of a backup and the free space for it.',
  })
  @ApiOkResponse({ type: BackupEstimateDto })
  estimate(@Body() options: BackupOptionsDto) {
    return this.jobs.estimate(options);
  }

  @Post('jobs')
  @ApiOperation({
    summary:
      'Create a backup job. It waits for web to upload its database snapshot.',
  })
  @ApiCreatedResponse({ type: BackupJobDto })
  @ApiConflictResponse({
    description: 'Another backup or a restore is in progress.',
  })
  @ApiResponse({
    status: 507,
    description: 'The backup will not fit in the backups directory.',
  })
  create(@Body() dto: CreateBackupJobDto) {
    return this.jobs.create({
      options: dto.options ?? {},
      passphrase: dto.passphrase,
      requestedBy: {
        userId: dto.requestedBy.userId,
        label: dto.requestedBy.label,
      },
    });
  }

  @Get('jobs')
  @ApiOperation({ summary: 'List recent backup jobs, newest first.' })
  @ApiOkResponse({ type: [BackupJobDto] })
  list() {
    return this.jobs.list();
  }

  @Get('jobs/:id')
  @ApiOkResponse({ type: BackupJobDto })
  get(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.jobs.get(id);
  }

  @Put('jobs/:id/web-snapshot')
  @ApiOperation({
    summary: "Upload web's database snapshot and start the backup job.",
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody(webSnapshotBody)
  @ApiOkResponse({ type: BackupJobDto })
  @ApiConflictResponse({
    description: 'The job is not waiting for a web snapshot.',
  })
  uploadWebSnapshot(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() request: FastifyRequest,
  ) {
    return this.jobs.receiveWebSnapshot(id, request.raw);
  }

  @Post('jobs/:id/cancel')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Cancel a backup job. Its partial file is removed and stopped devices start again.',
  })
  @ApiOkResponse({ type: BackupJobDto })
  @ApiConflictResponse({ description: 'The job is no longer active.' })
  cancel(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.jobs.cancel(id);
  }
}
