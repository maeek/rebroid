import { ConflictException, Inject, Injectable } from '@nestjs/common';
import type {
  CloneAndroidDevice,
  CreateAndroidDevice,
} from '@rebroid/core/contracts/android-devices';
import {
  APK_CATALOG,
  availableToApkOwner,
  type ApkCatalogPort,
  type UploadedApkReference,
} from '../../../apk/contracts/apk-catalog.port';
import { resolveContainerImage } from '../../../common/container-image-reference';
import { RedroidRuntimeConfigService } from '../../../config/redroid-runtime-config.service';
import {
  EGRESS_GATEWAYS,
  type EgressGatewaysPort,
} from '../../../egress-gateways/contracts/egress-gateways.port';
import {
  assertEgressRoutingEnabled,
  unknownEgressGatewayError,
} from '../../../egress-gateways/contracts/egress-routing';
import { FeatureFlagsService } from '../../../feature-flags/feature-flags.service';
import { SettingsService } from '../../../settings/settings.service';
import { AndroidAppsRuntimeStateReconciler } from '../../common/services/android-apps-runtime-state-reconciler.service';
import { assertContainerArgsAccess } from '../utils/application-container-args-access';
import {
  assertApplicationImageAccess,
  type ApplicationImageAccess,
} from '../utils/application-image-access';
import {
  assertAppNameAvailable,
  availableCloneName,
} from '../utils/application-names';
import { AndroidAppsRegistrationService } from './android-apps-registration.service';
import { OwnerAppNamesService } from './owner-app-names.service';

const unavailableApk = () =>
  new ConflictException({
    statusCode: 409,
    code: 'apk_unavailable',
    message: 'The uploaded APK is unavailable for this app.',
  });

/** Decides whether an account may have a new device, from settings or as a copy, and registers it. */
@Injectable()
export class AndroidAppsCreationService {
  constructor(
    @Inject(APK_CATALOG) private readonly apks: ApkCatalogPort,
    private readonly features: FeatureFlagsService,
    @Inject(EGRESS_GATEWAYS)
    private readonly gateways: Pick<EgressGatewaysPort, 'describeGateways'>,
    private readonly names: OwnerAppNamesService,
    private readonly reconciler: AndroidAppsRuntimeStateReconciler,
    private readonly redroidConfig: RedroidRuntimeConfigService,
    private readonly registration: AndroidAppsRegistrationService,
    private readonly settings: SettingsService,
  ) {}

  async create(
    dto: CreateAndroidDevice,
    maxOpenApps?: number,
    imageAccess: ApplicationImageAccess = 'admin',
  ) {
    if (dto.networkPolicyEnabled !== false) {
      this.features.assertEnabled('feature.firewall');
    }
    if (dto.egressGatewayId) {
      assertEgressRoutingEnabled(this.features);
      const known = await this.gateways.describeGateways([dto.egressGatewayId]);
      if (!known.has(dto.egressGatewayId))
        throw unknownEgressGatewayError('egressGatewayId');
    }
    const settings = await this.settings.getSettings();
    const containerImage = resolveContainerImage(
      dto.containerImage ?? settings.defaultContainerImage,
      settings.dockerImageRegistry,
    );
    assertApplicationImageAccess(
      containerImage,
      imageAccess,
      this.redroidConfig.privileged,
    );
    assertContainerArgsAccess(dto.containerArgs, {
      // The trusted web service marks platform administrators with image access "admin".
      administrator: imageAccess === 'admin',
      privileged: this.redroidConfig.privileged,
    });
    const ownerUserId = dto.ownerUserId?.trim() || null;
    const name = dto.name.trim();
    return this.names.inTurn(ownerUserId, async () => {
      assertAppNameAvailable(name, await this.names.keysOf(ownerUserId));
      const register = (apk: UploadedApkReference | null) =>
        this.registration.register(
          { ...dto, name },
          settings,
          containerImage,
          apk,
          maxOpenApps,
        );
      if (!dto.uploadedApkId) return register(null);
      let admitted = false;
      try {
        return await this.apks.withReference(dto.uploadedApkId, (apk) => {
          if (!availableToApkOwner(apk, ownerUserId)) throw unavailableApk();
          admitted = true;
          return register(apk);
        });
      } catch (error) {
        if (!admitted && error instanceof ConflictException)
          throw unavailableApk();
        throw error;
      }
    });
  }

  async clone(
    id: string,
    dto: CloneAndroidDevice,
    maxOpenApps?: number,
    imageAccess: ApplicationImageAccess = 'admin',
  ) {
    this.features.assertEnabled('feature.firewall');
    const [source, settings] = await Promise.all([
      this.reconciler.reconcileById(id),
      this.settings.getSettings(),
    ]);
    const containerImage = resolveContainerImage(
      source.containerImage,
      settings.dockerImageRegistry,
    );
    assertApplicationImageAccess(
      containerImage,
      imageAccess,
      this.redroidConfig.privileged,
    );
    const ownerUserId = dto.ownerUserId?.trim() || null;
    return this.names.inTurn(ownerUserId, async () => {
      const names = await this.names.keysOf(ownerUserId);
      const name = dto.name?.trim() ?? availableCloneName(source.name, names);
      assertAppNameAvailable(name, names);
      const uploadedApk = source.uploadedApkId
        ? await this.apks.cloneForOwner(source.uploadedApkId, ownerUserId)
        : null;
      const register = (apk: UploadedApkReference | null) =>
        this.registration.register(
          {
            name,
            ownerUserId: ownerUserId ?? undefined,
            inactivityTimeoutSeconds: source.inactivityTimeoutSeconds,
            memoryLimitMb: source.memoryLimitMb ?? undefined,
            cpuLimitCpus: source.cpuLimitCpus ?? undefined,
            containerArgs: source.containerArgs ?? undefined,
          },
          settings,
          containerImage,
          apk,
          maxOpenApps,
        );
      return uploadedApk
        ? this.apks.withReference(uploadedApk.id, register)
        : register(null);
    });
  }
}
