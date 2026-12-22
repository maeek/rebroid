import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BrowserEventsModule } from '../../browser-events/browser-events.module';
import { FeatureFlagsModule } from '../../feature-flags/feature-flags.module';
import { OpenMachineLedgerModule } from '../../open-machine-ledger/open-machine-ledger.module';
import { MetricsModule } from '../../metrics/metrics.module';
import { SettingsModule } from '../../settings/settings.module';
import { LoggingModule } from '../../logging/logging.module';
import { ExternalAndroidDevice } from './devices/external-android-device.entity';
import { ExternalAndroidDevicesController } from './devices/external-android-devices.controller';
import { ExternalAndroidDevicesService } from './devices/external-android-devices.service';
import { ExternalDeviceAttempts } from './devices/external-device-attempts.service';
import { ExternalDeviceOperationLock } from './devices/external-device-operation-lock';
import { ExternalDevicePolicyService } from './devices/external-device-policy.service';
import { ExternalDeviceRememberedVerification } from './devices/external-device-remembered-verification.service';
import { ExternalDeviceUnattendedConnect } from './devices/external-device-unattended-connect.service';
import { ExternalDevicesRepository } from './devices/external-devices.repository';
import { ExternalDevicesSweeper } from './devices/external-devices-sweeper.service';
import { ExternalAdbBrokerClient } from './devices/external-adb-broker.client';
import { ExternalDeviceViewerController } from './devices/external-device-viewer.controller';
import { ExternalDeviceViewerService } from './devices/external-device-viewer.service';
import { ExternalAutomationDeviceService } from './devices/external-automation-device.service';
import { ExternalViewerAdministrationController } from './devices/external-viewer-administration.controller';
import { ExternalDevicesFeatureSupportService } from './devices/external-devices-feature-support.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([ExternalAndroidDevice]),
    BrowserEventsModule,
    FeatureFlagsModule,
    LoggingModule,
    MetricsModule,
    OpenMachineLedgerModule,
    SettingsModule,
  ],
  controllers: [
    ExternalViewerAdministrationController,
    ExternalAndroidDevicesController,
    ExternalDeviceViewerController,
  ],
  providers: [
    ExternalDevicesFeatureSupportService,
    ExternalDevicesRepository,
    ExternalDevicePolicyService,
    ExternalDeviceOperationLock,
    ExternalDeviceAttempts,
    ExternalDevicesSweeper,
    ExternalDeviceRememberedVerification,
    ExternalAndroidDevicesService,
    ExternalDeviceUnattendedConnect,
    ExternalAdbBrokerClient,
    ExternalDeviceViewerService,
    ExternalAutomationDeviceService,
  ],
  exports: [ExternalAutomationDeviceService, ExternalAndroidDevicesService],
})
export class ExternalAndroidDevicesModule {}
