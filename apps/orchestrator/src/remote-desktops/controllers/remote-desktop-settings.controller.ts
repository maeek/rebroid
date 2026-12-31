import { Body, Controller, Get, Inject, Put } from '@nestjs/common';
import {
  type RemoteDesktopSettings,
  updateRemoteDesktopSettingsSchema,
} from '@rebroid/core/contracts/remote-desktops';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import {
  REMOTE_DESKTOP_SETTINGS,
  type RemoteDesktopSettingsStorage,
} from '../../settings/contracts/settings-ports';
import { REMOTE_DESKTOPS_FEATURE } from '../remote-desktops-feature';

@Controller('platform/remote-desktop-settings')
@RequiresFeature(REMOTE_DESKTOPS_FEATURE)
export class RemoteDesktopSettingsController {
  constructor(
    @Inject(REMOTE_DESKTOP_SETTINGS)
    private readonly settings: RemoteDesktopSettingsStorage,
  ) {}

  @Get()
  read(): Promise<RemoteDesktopSettings> {
    return this.settings.readRemoteDesktopSettings();
  }

  /** Applies to every new connection. Open sessions stay open. */
  @Put()
  update(
    @Body({ schema: updateRemoteDesktopSettingsSchema })
    dto: RemoteDesktopSettings,
  ): Promise<RemoteDesktopSettings> {
    return this.settings.updateRemoteDesktopSettings(dto);
  }
}
