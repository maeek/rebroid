import { assertMutableApplication } from '../../common/utils/mutable-application';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { resolveContainerImage } from '../../../common/container-image-reference';
import { RedroidRuntimeConfigService } from '../../../config/redroid-runtime-config.service';
import { applyRedroidDefaultContainerArgs } from '@rebroid/core/android/redroid-runtime';
import {
  APK_CATALOG,
  availableToApkOwner,
  type ApkCatalogPort,
} from '../../../apk/contracts/apk-catalog.port';
import { SettingsService } from '../../../settings/settings.service';
import type {
  UpdateAndroidDevice,
  UpdateAndroidDeviceApk,
} from '@rebroid/core/contracts/android-devices';
import { AndroidAppsLifecycleTransitionService } from '../../common/services/android-apps-lifecycle-transition.service';
import { AndroidAppsQueryService } from '../../common/services/android-apps-query.service';
import { AndroidAppsRuntimeStateReconciler } from '../../common/services/android-apps-runtime-state-reconciler.service';
import { AndroidApplicationStatus } from '../../contracts/android-application-status';
import { AndroidAppsApkInstallLifecycleService } from '../../provisioning/services/android-apps-apk-install-lifecycle.service';
import { AndroidApplicationFactory } from './android-application.factory';
import { AndroidAppsRuntimePreparationService } from './android-apps-runtime-preparation.service';
import { AndroidRuntimeImageResolverService } from './android-runtime-image-resolver.service';
import { OwnerAppNamesService } from './owner-app-names.service';
import { LifecycleBackgroundJobRunner } from '../../common/services/lifecycle-background-job-runner.service';
import {
  assertApplicationImageAccess,
  type ApplicationImageAccess,
} from '../utils/application-image-access';
import { assertAppNameAvailable, appNameKey } from '../utils/application-names';
import { errorBody } from '../../../common/errors/error-body';
import { assertContainerArgsAccess } from '../utils/application-container-args-access';

/** Changes the settings, the APK and the saved profiles of a device that exists. */
@Injectable()
export class AndroidAppsConfigurationService {
  constructor(
    @Inject(APK_CATALOG) private readonly apks: ApkCatalogPort,
    private readonly applicationFactory: AndroidApplicationFactory,
    private readonly backgroundJobs: LifecycleBackgroundJobRunner,
    private readonly apkInstall: AndroidAppsApkInstallLifecycleService,
    private readonly queries: AndroidAppsQueryService,
    private readonly reconciler: AndroidAppsRuntimeStateReconciler,
    private readonly runtimeImages: AndroidRuntimeImageResolverService,
    private readonly runtimePreparation: AndroidAppsRuntimePreparationService,
    private readonly settings: SettingsService,
    private readonly transitions: AndroidAppsLifecycleTransitionService,
    private readonly redroidConfig: RedroidRuntimeConfigService,
    private readonly names: OwnerAppNamesService,
  ) {}

  async update(
    id: string,
    dto: UpdateAndroidDevice,
    imageAccess: ApplicationImageAccess = 'admin',
  ) {
    const { ownerUserId } = await this.queries.getStored(id);
    return this.names.inTurn(ownerUserId, () =>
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
    dto: UpdateAndroidDevice,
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
          await this.names.keysOf(stored.ownerUserId, id),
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

  async deleteSavedProfile(id: string, profileName: string) {
    const app = await this.getAppForProfileChange(id);
    await this.runtimePreparation.deleteSavedPersistentProfile(
      app,
      profileName,
    );
    return this.queries.decorate(app);
  }

  async updateApk(id: string, dto: UpdateAndroidDeviceApk) {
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
