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
  requestRestoreSchema,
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

@Controller('backups/restore')
export class RestoreController {
  constructor(
    private readonly preflights: RestorePreflightService,
    private readonly restores: RestoreService,
    @Inject(BACKUP_SETUP_ELIGIBILITY)
    private readonly setupEligibility: BackupSetupEligibilityPort,
  ) {}

  /**
   * Check a backup for a restore while Rebroid keeps running. Replaces any
   * earlier check.
   */
  @Post('preflights')
  startPreflight(
    @Body({ schema: startRestorePreflightSchema }) dto: StartRestorePreflight,
  ): Promise<RestorePreflight> {
    return this.preflights.start(dto);
  }

  @Get('preflights/:id')
  getPreflight(@Param('id', new ParseUUIDPipe()) id: string): RestorePreflight {
    return this.preflights.get(id);
  }

  /**
   * 409: The check is unusable, a backup or restore is in progress, the
   * instance is not eligible for a setup restore, or Rebroid runs without its
   * supervisor.
   */
  @Post()
  @HttpCode(202)
  request(
    @Body({ schema: requestRestoreSchema }) dto: RequestRestore,
  ): Promise<RestoreRequested> {
    return this.restores.request({
      ...dto,
      requestedBy: dto.requestedBy ?? null,
    });
  }

  @Get('status')
  status(): RestoreStatus {
    return this.restores.status();
  }

  @Get('result')
  result(): Promise<RestoreResult> {
    return this.restores.result();
  }

  @Post('result/dismiss')
  @HttpCode(200)
  dismissResult(): Promise<RestoreResult> {
    return this.restores.dismissResult();
  }

  @Get('setup-eligibility')
  setupEligibilityCheck(): Promise<BackupSetupEligibility> {
    return this.setupEligibility.check();
  }
}
