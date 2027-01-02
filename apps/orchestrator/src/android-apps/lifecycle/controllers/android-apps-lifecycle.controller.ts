import {
  Body,
  Controller,
  Delete,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import {
  startAndroidDeviceSchema,
  stopAndroidDeviceSchema,
  updateAndroidDeviceApkSchema,
  type StartAndroidDevice,
  type StopAndroidDevice,
  type UpdateAndroidDeviceApk,
} from '@rebroid/core/contracts/android-devices';
import { ApplicationCommandResultDto } from '../../common/dto/application-command-result.dto';
import { OpenMachineQuota } from '../../../open-machine-ledger/contracts/open-machine-quota.decorator';
import { AndroidAppsLifecycleService } from '../services/android-apps-lifecycle.service';
import { RequiresFeature } from '../../../feature-flags/feature-flags.guard';
import { DeviceCaller } from '../../../zones/contracts/device-caller.decorator';
import {
  ZONES,
  type ZoneMember,
  type ZonesPort,
} from '../../../zones/contracts/zones.port';

@RequiresFeature('feature.android')
@Controller('devices')
export class AndroidAppsLifecycleController {
  constructor(
    private readonly lifecycle: AndroidAppsLifecycleService,
    @Inject(ZONES)
    private readonly zones: Pick<ZonesPort, 'assertMayUse'>,
  ) {}

  @Delete(':id/lifecycle/profiles/:profileName')
  async deleteSavedProfile(
    @Param('id') id: string,
    @Param('profileName') profileName: string,
  ) {
    return ApplicationCommandResultDto.fromEntity(
      await this.lifecycle.deleteSavedProfile(id, profileName),
    );
  }

  @Post(':id/lifecycle/start')
  async start(
    @Param('id') id: string,
    @Body({ schema: startAndroidDeviceSchema }) dto: StartAndroidDevice,
    @DeviceCaller() caller: ZoneMember,
    @OpenMachineQuota() maxOpenApps?: number,
  ) {
    this.zones.assertMayUse(caller, 'local');
    return ApplicationCommandResultDto.fromEntity(
      await this.lifecycle.start(id, dto, maxOpenApps),
    );
  }

  /**
   * Stop the application. Returns once the app is stopping; the container stop
   * and cleanup finish in the background.
   */
  @Post(':id/lifecycle/stop')
  async stop(
    @Param('id') id: string,
    @Body({ schema: stopAndroidDeviceSchema }) { restart }: StopAndroidDevice,
    @DeviceCaller() caller: ZoneMember,
  ) {
    // Refused before the stop, so that the device is not left off.
    if (restart) this.zones.assertMayUse(caller, 'local');
    return ApplicationCommandResultDto.fromEntity(
      await (restart
        ? this.lifecycle.stopForRestart(id)
        : this.lifecycle.stop(id)),
    );
  }

  /**
   * Replace a stopped or errored application runtime and start it with its
   * active profile.
   */
  @Post(':id/lifecycle/recreate')
  @HttpCode(200)
  async recreate(
    @Param('id') id: string,
    @DeviceCaller() caller: ZoneMember,
    @OpenMachineQuota() maxOpenApps?: number,
  ) {
    this.zones.assertMayUse(caller, 'local');
    return ApplicationCommandResultDto.fromEntity(
      await this.lifecycle.recreate(id, maxOpenApps),
    );
  }

  @Put(':id/lifecycle/apk')
  async updateApk(
    @Param('id') id: string,
    @Body({ schema: updateAndroidDeviceApkSchema }) dto: UpdateAndroidDeviceApk,
  ) {
    return ApplicationCommandResultDto.fromEntity(
      await this.lifecycle.updateApk(id, dto),
    );
  }
}
