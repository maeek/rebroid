import { assertMutableApplication } from '../../common/utils/mutable-application';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { KeyedSerialQueue } from '../../../common/keyed-serial-queue';
import { resolveContainerImage } from '../../../common/container-image-reference';
import { RedroidRuntimeConfigService } from '../../../config/redroid-runtime-config.service';
import { applyRedroidDefaultContainerArgs } from '@rebroid/core/android/redroid-runtime';
import {
  APK_CATALOG,
  availableToApkOwner,
  type ApkCatalogPort,
  type UploadedApkReference,
} from '../../../apk/contracts/apk-catalog.port';
import { SettingsService } from '../../../settings/settings.service';
import { CloneAndroidApplicationDto } from '../../common/dto/clone-android-application.dto';
import { CreateAndroidApplicationDto } from '../../common/dto/create-android-application.dto';
import { UpdateAndroidApplicationDto } from '../../common/dto/update-android-application.dto';
import { AndroidAppsLifecycleTransitionService } from '../../common/services/android-apps-lifecycle-transition.service';
import { AndroidAppsLogService } from '../../common/services/android-apps-log.service';
import { AndroidAppsQueryService } from '../../common/services/android-apps-query.service';
import { AndroidAppsRuntimeStateReconciler } from '../../common/services/android-apps-runtime-state-reconciler.service';
import { AndroidAppsStateWriter } from '../../common/services/android-apps-state-writer.service';
import { AndroidApplicationStatus } from '../../contracts/android-application-status';
import { AndroidApplicationsRepository } from '../../persistence/android-applications.repository';
import { AndroidAppsApkInstallLifecycleService } from '../../provisioning/services/android-apps-apk-install-lifecycle.service';
import { AndroidAppsProvisioningService } from '../../provisioning/services/android-apps-provisioning.service';
import { AndroidApplicationFactory } from './android-application.factory';
import { AndroidAppsRuntimePreparationService } from './android-apps-runtime-preparation.service';
import { AndroidRuntimeImageResolverService } from './android-runtime-image-resolver.service';
import { LifecycleBackgroundJobRunner } from '../../common/services/lifecycle-background-job-runner.service';
import { SwitchApplicationProfileDto } from '../dto/switch-application-profile.dto';
import { UpdateAndroidApplicationApkDto } from '../dto/update-android-application-apk.dto';
import { FeatureFlagsService } from '../../../feature-flags/feature-flags.service';
import {
  assertApplicationImageAccess,
  type ApplicationImageAccess,
} from '../utils/application-image-access';
import {
  assertAppNameAvailable,
  availableCloneName,
  appNameKey,
} from '../utils/application-names';
import { errorBody } from '../../../common/errors/error-body';
import {
  ENGINE_PAGE_READS,
  type EnginePageReadsPort,
} from '../../../docker/contracts/engine-page-reads.port';
import { assertContainerArgsAccess } from '../utils/application-container-args-access';
import {
  EGRESS_GATEWAYS,
  type EgressGatewaysPort,
} from '../../../egress-gateways/contracts/egress-gateways.port';
import {
  assertEgressRoutingEnabled,
  unknownEgressGatewayError,
} from '../../../egress-gateways/contracts/egress-routing';

type ApplicationSettings = Awaited<ReturnType<SettingsService['getSettings']>>;

const unavailableApk = () =>
  new ConflictException({
    statusCode: 409,
    code: 'apk_unavailable',
    message: 'The uploaded APK is unavailable for this app.',
  });

@Injectable()
export class AndroidAppsConfigurationService {
  private readonly ownerConfiguration = new KeyedSerialQueue<string | null>();

  constructor(
    private readonly applications: AndroidApplicationsRepository,
    @Inject(APK_CATALOG) private readonly apks: ApkCatalogPort,
    private readonly applicationFactory: AndroidApplicationFactory,
    private readonly backgroundJobs: LifecycleBackgroundJobRunner,
    private readonly apkInstall: AndroidAppsApkInstallLifecycleService,
    private readonly logs: AndroidAppsLogService,
    private readonly provisioning: AndroidAppsProvisioningService,
    private readonly queries: AndroidAppsQueryService,
    private readonly reconciler: AndroidAppsRuntimeStateReconciler,
    private readonly runtimeImages: AndroidRuntimeImageResolverService,
    private readonly runtimePreparation: AndroidAppsRuntimePreparationService,
    private readonly settings: SettingsService,
    private readonly transitions: AndroidAppsLifecycleTransitionService,
    private readonly writer: AndroidAppsStateWriter,
    private readonly features: FeatureFlagsService,
    private readonly redroidConfig: RedroidRuntimeConfigService,
    @Inject(EGRESS_GATEWAYS)
    private readonly gateways: Pick<EgressGatewaysPort, 'describeGateways'>,
    @Inject(ENGINE_PAGE_READS)
    private readonly engine: EnginePageReadsPort,
  ) {}

  async defaultImagePlayServices() {
    const { defaultContainerImage, dockerImageRegistry } =
      await this.settings.getSettings();
    const reference = resolveContainerImage(
      defaultContainerImage,
      dockerImageRegistry,
    );
    return {
      image: defaultContainerImage,
      includesGooglePlay: await this.engine.readForPage(() =>
        this.runtimeImages.includesGooglePlay(reference),
      ),
    };
  }

  async create(
    dto: CreateAndroidApplicationDto,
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
    return this.ownerConfiguration.run(ownerUserId, async () => {
      assertAppNameAvailable(name, await this.ownerNameKeys(ownerUserId));
      const provision = (apk: UploadedApkReference | null) =>
        this.provision(
          { ...dto, name },
          settings,
          containerImage,
          apk,
          maxOpenApps,
        );
      if (!dto.uploadedApkId) return provision(null);
      let admitted = false;
      try {
        return await this.apks.withReference(dto.uploadedApkId, (apk) => {
          if (!availableToApkOwner(apk, ownerUserId)) throw unavailableApk();
          admitted = true;
          return provision(apk);
        });
      } catch (error) {
        if (!admitted && error instanceof ConflictException)
          throw unavailableApk();
        throw error;
      }
    });
  }

  private async provision(
    dto: CreateAndroidApplicationDto,
    settings: ApplicationSettings,
    containerImage: string,
    uploadedApk: UploadedApkReference | null,
    maxOpenApps?: number,
  ) {
    const runtimeKind = await this.runtimeImages.resolveKind(containerImage);
    const app = this.applications.create(
      this.applicationFactory.initialFields(
        dto,
        settings,
        containerImage,
        runtimeKind,
      ),
    );

    app.id = randomUUID();
    this.applicationFactory.assignGeneratedNames(app);
    if (uploadedApk) {
      this.applicationFactory.applyUploadedApk(app, uploadedApk);
    }
    const reserve = () => this.transitions.createProvisionJob(app, maxOpenApps);
    await this.backgroundJobs.submit(
      // Turning the features off checks for routed devices and writes in one step; a device with a
      // gateway is saved before that check or sees the features off.
      app.egressGatewayId
        ? this.features.runWithStableFlags(async () => {
            assertEgressRoutingEnabled(this.features);
            return reserve();
          })
        : reserve(),
      (reservation) => this.provisioning.provision(reservation),
    );
    await this.logs.append(app.id, 'Application record created', {
      name: app.name,
      ownerUserId: app.ownerUserId,
      image: app.containerImage,
      hasApk: Boolean(uploadedApk),
    });

    return this.queries.decorate(app);
  }

  async clone(
    id: string,
    dto: CloneAndroidApplicationDto,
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
    return this.ownerConfiguration.run(ownerUserId, async () => {
      const names = await this.ownerNameKeys(ownerUserId);
      const name = dto.name?.trim() ?? availableCloneName(source.name, names);
      assertAppNameAvailable(name, names);
      const uploadedApk = source.uploadedApkId
        ? await this.apks.cloneForOwner(source.uploadedApkId, ownerUserId)
        : null;
      const provision = (apk: UploadedApkReference | null) =>
        this.provision(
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
        ? this.apks.withReference(uploadedApk.id, provision)
        : provision(null);
    });
  }

  async update(
    id: string,
    dto: UpdateAndroidApplicationDto,
    imageAccess: ApplicationImageAccess = 'admin',
  ) {
    const { ownerUserId } = await this.queries.getStored(id);
    return this.ownerConfiguration.run(ownerUserId, () =>
      this.updateConfiguration(id, dto, imageAccess),
    );
  }

  /** A changed image with its runtime kind, or null when the update keeps the current image. */
  private async resolveImageChange(
    current: string,
    requested: string | undefined,
    imageAccess: ApplicationImageAccess,
  ) {
    if (requested === undefined) return null;
    const settings = await this.settings.getSettings();
    const containerImage = resolveContainerImage(
      requested,
      settings.dockerImageRegistry,
    );
    // Older records may store the image without the registry, so compare resolved references.
    if (
      containerImage === current ||
      containerImage ===
        resolveContainerImage(current, settings.dockerImageRegistry)
    )
      return null;
    assertApplicationImageAccess(
      containerImage,
      imageAccess,
      this.redroidConfig.privileged,
    );
    return {
      containerImage,
      runtimeKind: await this.runtimeImages.resolveKind(containerImage),
    };
  }

  private async updateConfiguration(
    id: string,
    dto: UpdateAndroidApplicationDto,
    imageAccess: ApplicationImageAccess,
  ) {
    const stored = await this.queries.getStored(id);
    const image = await this.resolveImageChange(
      stored.containerImage,
      dto.containerImage?.trim(),
      imageAccess,
    );
    const name = dto.name?.trim();
    const renamed = name !== undefined && name !== stored.name;
    if (renamed) {
      if (name.length < 2) throw new BadRequestException({ fields: ['name'] });
      if (appNameKey(name) !== appNameKey(stored.name)) {
        assertAppNameAvailable(
          name,
          await this.ownerNameKeys(stored.ownerUserId, id),
        );
      }
    }
    const saved = await this.transitions.updateConfiguration(id, (app) => {
      assertContainerArgsAccess(dto.containerArgs, {
        administrator: imageAccess === 'admin',
        privileged: this.redroidConfig.privileged,
        current: app.containerArgs,
      });
      // The image may have changed since it was resolved; a stale resolution only applies when it still differs.
      const nextImage =
        image && image.containerImage !== app.containerImage ? image : null;
      const containerImage = nextImage?.containerImage ?? app.containerImage;
      const runtimeKind = nextImage ? nextImage.runtimeKind : app.runtimeKind;
      let containerArgs =
        dto.containerArgs === undefined
          ? undefined
          : applyRedroidDefaultContainerArgs(
              containerImage,
              dto.containerArgs,
              runtimeKind,
            );
      // A new image brings its own boot defaults, so normalize the arguments it will start with.
      if (nextImage && containerArgs === undefined) {
        containerArgs = applyRedroidDefaultContainerArgs(
          containerImage,
          app.containerArgs,
          runtimeKind,
        );
      }
      const recreate =
        nextImage !== null ||
        this.runtimePreparation.shouldRecreateContainerOnUpdate(app, {
          ...dto,
          containerArgs,
        });
      return {
        name: renamed ? name : undefined,
        containerImage: nextImage?.containerImage,
        runtimeKind: nextImage?.runtimeKind,
        inactivityTimeoutSeconds: dto.inactivityTimeoutSeconds,
        memoryLimitMb: dto.memoryLimitMb,
        cpuLimitCpus: dto.cpuLimitCpus,
        containerArgs,
        recreateContainerOnNextStart:
          recreate &&
          (app.containerId ||
            app.status === AndroidApplicationStatus.Provisioning)
            ? true
            : undefined,
      };
    });
    return this.queries.decorate(saved);
  }

  private async ownerNameKeys(ownerUserId: string | null, exceptId?: string) {
    const apps = await this.applications.findOwnerAppNames(ownerUserId);
    return new Set(
      apps
        .filter((app) => app.id !== exceptId)
        .map((app) => appNameKey(app.name)),
    );
  }

  async switchProfile(id: string, dto: SwitchApplicationProfileDto) {
    const app = await this.getAppForProfileChange(id);
    if (this.backgroundJobs.hasWork(id)) {
      throw new ConflictException(
        errorBody(
          'application_busy',
          'Wait for the current app operation to finish before switching profiles.',
          { retryable: true },
        ),
      );
    }
    await this.runtimePreparation.switchProfile(app, dto);
    return this.writer.saveRuntimeReplacement(app);
  }

  async deleteSavedProfile(id: string, profileName: string) {
    const app = await this.getAppForProfileChange(id);
    await this.runtimePreparation.deleteSavedPersistentProfile(
      app,
      profileName,
    );
    return this.queries.decorate(app);
  }

  async updateApk(id: string, dto: UpdateAndroidApplicationApkDto) {
    const current = await this.reconciler.reconcileById(id);
    assertMutableApplication(current);
    const app = await this.apks.withReference(
      dto.uploadedApkId,
      async (uploadedApk) => {
        if (!availableToApkOwner(uploadedApk, current.ownerUserId)) {
          throw new ConflictException(
            'Uploaded APK does not belong to this application owner.',
          );
        }
        if (this.backgroundJobs.hasWork(id)) {
          throw new ConflictException(
            errorBody(
              'application_busy',
              'Wait for the current app operation to finish before changing the attached APK.',
              { retryable: true },
            ),
          );
        }
        return this.transitions.updateConfiguration(id, (stored) => {
          this.applicationFactory.applyUploadedApk(stored, uploadedApk);
          const {
            uploadedApkId,
            apkFilePath,
            apkOriginalName,
            apkPackageName,
          } = stored;
          return {
            uploadedApkId,
            apkFilePath,
            apkOriginalName,
            apkPackageName,
          };
        });
      },
    );

    if (app.status !== AndroidApplicationStatus.Running) {
      return this.queries.decorate(app);
    }

    await this.apkInstall.begin(
      app,
      'Installing updated APK. Viewer is available while installation finishes.',
    );
    return this.queries.getStored(id);
  }

  private async getAppForProfileChange(id: string) {
    const app = await this.reconciler.reconcileById(id);
    assertMutableApplication(app);
    await this.transitions.assertNoRecreation(id);
    return app;
  }
}
