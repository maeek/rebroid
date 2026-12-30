import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { CreateAndroidDevice } from '@rebroid/core/contracts/android-devices';
import type { UploadedApkReference } from '../../../apk/contracts/apk-catalog.port';
import { assertEgressRoutingEnabled } from '../../../egress-gateways/contracts/egress-routing';
import { FeatureFlagsService } from '../../../feature-flags/feature-flags.service';
import type { SettingsService } from '../../../settings/settings.service';
import { AndroidAppsLifecycleTransitionService } from '../../common/services/android-apps-lifecycle-transition.service';
import { AndroidAppsLogService } from '../../common/services/android-apps-log.service';
import { AndroidAppsQueryService } from '../../common/services/android-apps-query.service';
import { LifecycleBackgroundJobRunner } from '../../common/services/lifecycle-background-job-runner.service';
import { AndroidApplicationsRepository } from '../../persistence/android-applications.repository';
import { AndroidAppsProvisioningService } from '../../provisioning/services/android-apps-provisioning.service';
import { AndroidApplicationFactory } from './android-application.factory';
import { AndroidRuntimeImageResolverService } from './android-runtime-image-resolver.service';

type ApplicationSettings = Awaited<ReturnType<SettingsService['getSettings']>>;

/** Saves the record of a device that was allowed and starts to set it up. */
@Injectable()
export class AndroidAppsRegistrationService {
  constructor(
    private readonly applications: AndroidApplicationsRepository,
    private readonly applicationFactory: AndroidApplicationFactory,
    private readonly backgroundJobs: LifecycleBackgroundJobRunner,
    private readonly features: FeatureFlagsService,
    private readonly logs: AndroidAppsLogService,
    private readonly provisioning: AndroidAppsProvisioningService,
    private readonly queries: AndroidAppsQueryService,
    private readonly runtimeImages: AndroidRuntimeImageResolverService,
    private readonly transitions: AndroidAppsLifecycleTransitionService,
  ) {}

  async register(
    dto: CreateAndroidDevice,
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
}
