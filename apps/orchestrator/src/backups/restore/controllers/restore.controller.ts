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
  BACKUP_SETUP_ELIGIBILITY,
  type BackupSetupEligibilityPort,
} from '../../contracts/backup-setup-eligibility.port';
import {
  BackupSetupEligibilityDto,
  RequestRestoreDto,
  RestorePreflightDto,
  RestoreRequestedDto,
  RestoreResultDto,
  RestoreStatusDto,
  StartRestorePreflightDto,
} from '../dto/restore.dto';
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
  @ApiCreatedResponse({ type: RestorePreflightDto })
  @ApiNotFoundResponse({ description: 'The backup file does not exist.' })
  @ApiConflictResponse({ description: 'A backup or restore is in progress.' })
  startPreflight(@Body() dto: StartRestorePreflightDto) {
    return this.preflights.start({
      fileName: dto.fileName,
      passphrase: dto.passphrase,
      requestedBy: dto.requestedBy
        ? { userId: dto.requestedBy.userId, label: dto.requestedBy.label }
        : null,
    });
  }

  @Get('preflights/:id')
  @ApiOperation({ summary: 'Read a restore check and its report.' })
  @ApiOkResponse({ type: RestorePreflightDto })
  @ApiNotFoundResponse({ description: 'The check expired or was replaced.' })
  getPreflight(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.preflights.get(id);
  }

  @Post()
  @HttpCode(202)
  @ApiOperation({
    summary:
      'Restore from a passed check: stop devices, then restart Rebroid to apply the backup.',
  })
  @ApiAcceptedResponse({ type: RestoreRequestedDto })
  @ApiConflictResponse({
    description:
      'The check is unusable, a backup or restore is in progress, the instance is not eligible for a setup restore, or Rebroid runs without its supervisor.',
  })
  @ApiResponse({
    status: 507,
    description: 'The restored device data will not fit.',
  })
  request(@Body() dto: RequestRestoreDto) {
    return this.restores.request({
      preflightId: dto.preflightId,
      keepCurrentDeviceData: dto.keepCurrentDeviceData,
      entryPoint: dto.entryPoint,
      requestedBy: dto.requestedBy
        ? { userId: dto.requestedBy.userId, label: dto.requestedBy.label }
        : null,
    });
  }

  @Get('status')
  @ApiOperation({ summary: 'Whether a restore is being checked or applied.' })
  @ApiOkResponse({ type: RestoreStatusDto })
  status() {
    return this.restores.status();
  }

  @Get('result')
  @ApiOperation({ summary: 'The result of the last restore.' })
  @ApiOkResponse({ type: RestoreResultDto })
  @ApiNotFoundResponse({ description: 'No restore has run.' })
  result() {
    return this.restores.result();
  }

  @Post('result/dismiss')
  @HttpCode(200)
  @ApiOperation({ summary: 'Hide the last restore result from the console.' })
  @ApiOkResponse({ type: RestoreResultDto })
  @ApiNotFoundResponse({ description: 'No restore has run.' })
  dismissResult() {
    return this.restores.dismissResult();
  }

  @Get('setup-eligibility')
  @ApiOperation({
    summary:
      'Whether the instance is still empty enough to restore from the setup screen.',
  })
  @ApiOkResponse({ type: BackupSetupEligibilityDto })
  setupEligibilityCheck() {
    return this.setupEligibility.check();
  }
}
