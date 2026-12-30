import {
  BadGatewayException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { FeatureFlagsService } from '../../../feature-flags/feature-flags.service';
import { MetricsService } from '../../../metrics/metrics.service';
import {
  offersAndroidDesktop,
  type ExternalDeviceConnection,
  type ExternalViewerDisplay,
} from '@rebroid/core/android/android-device';
import type { ExternalDeviceScreenshot } from '@rebroid/core/contracts/external-devices';
import type { ScreenPreview } from '@rebroid/core/contracts/shared-answers';
import { screenPreviewOf } from '../../../common/screen-preview';
import {
  ExternalAdbBrokerClient,
  type ExternalDesktopDisplay,
} from './external-adb-broker.client';
import { ExternalAndroidDevicesService } from './external-android-devices.service';

// A Full HD desktop at the density DeX uses on a typical monitor.
const dexDesktop: ExternalDesktopDisplay = {
  name: 'DeX desktop',
  newDisplay: { width: 1920, height: 1080, dpi: 160 },
};
// A landscape display at tablet density, so phone apps stay readable.
const secondDisplay: ExternalDesktopDisplay = {
  name: 'Second display',
  newDisplay: { width: 1920, height: 1080, dpi: 240 },
};

const extraDisplay = (
  display: ExternalViewerDisplay,
  connection: Pick<
    ExternalDeviceConnection,
    'desktopMode' | 'virtualDisplays' | 'profile'
  >,
  desktopMode: boolean,
) => {
  if (display === 'dex')
    return connection.desktopMode === 'samsung-dex' ? dexDesktop : null;
  if (display === 'second') {
    if (!connection.virtualDisplays) return null;
    if (!desktopMode || !offersAndroidDesktop(connection)) return secondDisplay;
    return {
      ...secondDisplay,
      newDisplay: { ...secondDisplay.newDisplay, desktopMode },
    };
  }
  return undefined;
};

@Injectable()
export class ExternalDeviceViewerService {
  constructor(
    private readonly devices: ExternalAndroidDevicesService,
    private readonly broker: ExternalAdbBrokerClient,
    private readonly features: FeatureFlagsService,
    @Optional() private readonly metrics?: MetricsService,
  ) {}

  async target(
    id: string,
    ownerUserId: string,
    attachmentId: string,
    administrator = false,
  ) {
    const device = await this.attachedDevice(
      id,
      ownerUserId,
      attachmentId,
      administrator,
    );
    return {
      deviceId: device.id,
      ownerUserId: device.ownerUserId,
      attachmentId,
    };
  }

  private async attachedDevice(
    id: string,
    ownerUserId: string,
    attachmentId: string,
    administrator: boolean,
  ) {
    this.features.assertEnabled('feature.external-devices');
    const device = await this.devices.get(id, {
      userId: ownerUserId,
      administrator,
    });
    if (device.ownerUserId !== ownerUserId)
      throw new NotFoundException('External device not found.');
    if (
      device.connection.state !== 'ready' ||
      device.connection.attachmentId !== attachmentId
    ) {
      this.metrics?.externalStaleAttachment('viewer');
      throw new ConflictException({
        code: 'external_adb_attachment_changed',
        message: 'The device attachment is unavailable.',
      });
    }
    if (!this.broker.enabled)
      throw new NotFoundException('External display is unavailable.');
    return device;
  }

  async open(
    id: string,
    owner: string,
    attachmentId: string,
    grants: string[],
    administrator = false,
    display: ExternalViewerDisplay = 'phone',
    desktopMode = false,
  ) {
    const device = await this.attachedDevice(
      id,
      owner,
      attachmentId,
      administrator,
    );
    const desktop = extraDisplay(display, device.connection, desktopMode);
    if (desktop === null)
      throw new ConflictException({
        code: 'external_desktop_unavailable',
        message: 'This device cannot open that display.',
      });
    await this.broker.synchronizeViewerFeatures();
    const { session } = await this.broker.createViewer(
      id,
      owner,
      attachmentId,
      ['video', 'audio', ...grants],
      desktop,
    );
    await this.target(id, owner, attachmentId, administrator);
    return {
      id: session.id,
      viewerPath: session.viewerPath,
      audioSupported: session.capabilities.includes('audio'),
      display,
      ...(desktop && {
        displaySize: {
          width: desktop.newDisplay.width,
          height: desktop.newDisplay.height,
          dpi: desktop.newDisplay.dpi,
        },
      }),
    };
  }

  /**
   * Asks the device now whether it can run a headless desktop, alongside what
   * the broker recorded at verification and what this console stored.
   */
  async desktopMode(
    id: string,
    owner: string,
    attachmentId: string,
    administrator = false,
  ) {
    await this.target(id, owner, attachmentId, administrator);
    const report = await this.broker
      .desktopMode(id, attachmentId)
      .catch((error: unknown) => {
        // A broker built before this check exists has no such endpoint.
        if (error instanceof NotFoundException)
          throw new ConflictException({
            code: 'external_adb_broker_outdated',
            message:
              'The device broker is older than this console. Update the display sidecar image.',
          });
        throw error;
      });
    const device = await this.attachedDevice(
      id,
      owner,
      attachmentId,
      administrator,
    );
    await this.devices.recordAttachmentActivity(id, attachmentId);
    return {
      ...report,
      recordedDesktopMode: device.connection.desktopMode ?? null,
      recordedVirtualDisplays: device.connection.virtualDisplays === true,
    };
  }

  /** A small picture of the device's screen, for lists. `screenshot` keeps the full size. */
  async preview(
    id: string,
    owner: string,
    attachmentId: string,
    administrator = false,
  ): Promise<ScreenPreview> {
    const { pngBase64 } = (await this.tool(
      id,
      owner,
      attachmentId,
      'screenshot',
      administrator,
    )) as ExternalDeviceScreenshot;
    return screenPreviewOf(Buffer.from(pngBase64, 'base64'), 'phone').catch(
      (cause: unknown) => {
        throw new BadGatewayException('The device did not show its screen.', {
          cause,
        });
      },
    );
  }

  async tool(
    id: string,
    owner: string,
    attachmentId: string,
    tool: 'screenshot' | 'logcat',
    administrator = false,
  ) {
    await this.target(id, owner, attachmentId, administrator);
    const result = await this.broker[tool](id, attachmentId);
    await this.target(id, owner, attachmentId, administrator);
    await this.devices.recordAttachmentActivity(id, attachmentId);
    return result;
  }
}
