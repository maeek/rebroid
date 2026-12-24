import {
  Body,
  Controller,
  Delete,
  HttpCode,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  androidDeviceCommandResultSchema,
  startAndroidDeviceSchema,
  stopAndroidDeviceSchema,
  switchAndroidDeviceProfileSchema,
  updateAndroidDeviceApkSchema,
  type StartAndroidDevice,
  type StopAndroidDevice,
  type SwitchAndroidDeviceProfile,
  type UpdateAndroidDeviceApk,
} from '@rebroid/core/contracts/android-devices';
import { ApplicationCommandResultDto } from '../../common/dto/application-command-result.dto';
import {
  ApiOpenMachineQuota,
  OpenMachineQuota,
} from '../../../open-machine-ledger/contracts/open-machine-quota.decorator';
import { AndroidAppsLifecycleService } from '../services/android-apps-lifecycle.service';
import { RequiresFeature } from '../../../feature-flags/feature-flags.guard';

@ApiTags('app-lifecycle')
@RequiresFeature('feature.android')
@Controller('devices')
export class AndroidAppsLifecycleController {
  constructor(private readonly lifecycle: AndroidAppsLifecycleService) {}

  @Post(':id/lifecycle/profile')
  @ApiOperation({
    summary:
      'Select the runtime profile volume used by the next container start.',
  })
  @ApiOkResponse({ standardSchema: androidDeviceCommandResultSchema })
  async switchProfile(
    @Param('id') id: string,
    @Body({ schema: switchAndroidDeviceProfileSchema })
    dto: SwitchAndroidDeviceProfile,
  ) {
    return ApplicationCommandResultDto.fromEntity(
      await this.lifecycle.switchProfile(id, dto),
    );
  }

  @Delete(':id/lifecycle/profiles/:profileName')
  @ApiOperation({
    summary: 'Delete a saved persistent runtime profile and its data volume.',
  })
  @ApiOkResponse({ standardSchema: androidDeviceCommandResultSchema })
  async deleteSavedProfile(
    @Param('id') id: string,
    @Param('profileName') profileName: string,
  ) {
    return ApplicationCommandResultDto.fromEntity(
      await this.lifecycle.deleteSavedProfile(id, profileName),
    );
  }

  @Post(':id/lifecycle/start')
  @ApiOpenMachineQuota()
  @ApiOperation({
    summary:
      'Start the application container, optionally selecting a runtime profile.',
  })
  @ApiOkResponse({ standardSchema: androidDeviceCommandResultSchema })
  async start(
    @Param('id') id: string,
    @Body({ schema: startAndroidDeviceSchema }) dto: StartAndroidDevice,
    @OpenMachineQuota() maxOpenApps?: number,
  ) {
    return ApplicationCommandResultDto.fromEntity(
      await this.lifecycle.start(id, dto, maxOpenApps),
    );
  }

  @Post(':id/lifecycle/stop')
  @ApiOperation({
    summary:
      'Stop the application. Returns once the app is stopping; the container stop and cleanup finish in the background.',
  })
  @ApiOkResponse({ standardSchema: androidDeviceCommandResultSchema })
  async stop(
    @Param('id') id: string,
    @Body({ schema: stopAndroidDeviceSchema }) { restart }: StopAndroidDevice,
  ) {
    return ApplicationCommandResultDto.fromEntity(
      await (restart
        ? this.lifecycle.stopForRestart(id)
        : this.lifecycle.stop(id)),
    );
  }

  @Post(':id/lifecycle/recreate')
  @ApiOpenMachineQuota()
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Replace a stopped or errored application runtime and start it with its active profile.',
  })
  @ApiOkResponse({ standardSchema: androidDeviceCommandResultSchema })
  @ApiConflictResponse({
    description:
      'The app has active lifecycle work, is still running, or requires the Firewall feature.',
  })
  async recreate(
    @Param('id') id: string,
    @OpenMachineQuota() maxOpenApps?: number,
  ) {
    return ApplicationCommandResultDto.fromEntity(
      await this.lifecycle.recreate(id, maxOpenApps),
    );
  }

  @Put(':id/lifecycle/apk')
  @ApiOkResponse({ standardSchema: androidDeviceCommandResultSchema })
  async updateApk(
    @Param('id') id: string,
    @Body({ schema: updateAndroidDeviceApkSchema }) dto: UpdateAndroidDeviceApk,
  ) {
    return ApplicationCommandResultDto.fromEntity(
      await this.lifecycle.updateApk(id, dto),
    );
  }
}
