import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  backupSetupEligibilitySchema,
  requestRestoreSchema,
  restorePreflightSchema,
  restoreRequestedSchema,
  restoreResultSchema,
  restoreStatusSchema,
  startRestorePreflightSchema,
  type BackupSetupEligibility,
  type RequestRestore,
  type RestorePreflight,
  type RestoreRequested,
  type RestoreResult,
  type RestoreStatus,
  type StartRestorePreflight,
} from '@rebroid/core/contracts/backups';
import {
  BACKUP_SETUP_ELIGIBILITY,
  type BackupSetupEligibilityPort,
} from '../../contracts/backup-setup-eligibility.port';
import { RestorePreflightService } from '../preflight/restore-preflight.service';
import { RestoreService } from '../restore.service';

@ApiTags('backups')
@Controller('backups/restore')
export class RestoreController {
  constructor(
    private readonly preflights: RestorePreflightService,
    private readonly restores: RestoreService,
    @Inject(BACKUP_SETUP_ELIGIBILITY)
    private readonly setupEligibility: BackupSetupEligibilityPort,
  ) {}

  @Post('preflights')
  @ApiOperation({
    summary:
      'Check a backup for a restore while Rebroid keeps running. Replaces any earlier check.',
  })
  @ApiCreatedResponse({ standardSchema: restorePreflightSchema })
  @ApiNotFoundResponse({ description: 'The backup file does not exist.' })
  @ApiConflictResponse({ description: 'A backup or restore is in progress.' })
  startPreflight(
    @Body({ schema: startRestorePreflightSchema }) dto: StartRestorePreflight,
  ): Promise<RestorePreflight> {
    return this.preflights.start(dto);
  }

  @Get('preflights/:id')
  @ApiOperation({ summary: 'Read a restore check and its report.' })
  @ApiOkResponse({ standardSchema: restorePreflightSchema })
  @ApiNotFoundResponse({ description: 'The check expired or was replaced.' })
  getPreflight(@Param('id', new ParseUUIDPipe()) id: string): RestorePreflight {
    return this.preflights.get(id);
  }

  @Post()
  @HttpCode(202)
  @ApiOperation({
    summary:
      'Restore from a passed check: stop devices, then restart Rebroid to apply the backup.',
  })
  @ApiAcceptedResponse({ standardSchema: restoreRequestedSchema })
  @ApiConflictResponse({
    description:
      'The check is unusable, a backup or restore is in progress, the instance is not eligible for a setup restore, or Rebroid runs without its supervisor.',
  })
  @ApiResponse({
    status: 507,
    description: 'The restored device data will not fit.',
  })
  request(
    @Body({ schema: requestRestoreSchema }) dto: RequestRestore,
  ): Promise<RestoreRequested> {
    return this.restores.request({
      ...dto,
      requestedBy: dto.requestedBy ?? null,
    });
  }

  @Get('status')
  @ApiOperation({ summary: 'Whether a restore is being checked or applied.' })
  @ApiOkResponse({ standardSchema: restoreStatusSchema })
  status(): RestoreStatus {
    return this.restores.status();
  }

  @Get('result')
  @ApiOperation({ summary: 'The result of the last restore.' })
  @ApiOkResponse({ standardSchema: restoreResultSchema })
  @ApiNotFoundResponse({ description: 'No restore has run.' })
  result(): Promise<RestoreResult> {
    return this.restores.result();
  }

  @Post('result/dismiss')
  @HttpCode(200)
  @ApiOperation({ summary: 'Hide the last restore result from the console.' })
  @ApiOkResponse({ standardSchema: restoreResultSchema })
  @ApiNotFoundResponse({ description: 'No restore has run.' })
  dismissResult(): Promise<RestoreResult> {
    return this.restores.dismissResult();
  }

  @Get('setup-eligibility')
  @ApiOperation({
    summary:
      'Whether the instance is still empty enough to restore from the setup screen.',
  })
  @ApiOkResponse({ standardSchema: backupSetupEligibilitySchema })
  setupEligibilityCheck(): Promise<BackupSetupEligibility> {
    return this.setupEligibility.check();
  }
}
