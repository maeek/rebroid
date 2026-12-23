import { Inject, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AndroidApplication } from '../android-application.entity';
import { ANDROID_APPS_APK_REFERENCES } from '../contracts/android-apps-apk-references.port';
import { ANDROID_APPS_IMAGE_REFERENCES } from '../contracts/android-apps-image-references.port';
import { ANDROID_APPS_RUNTIME_INVENTORY } from '../contracts/android-apps-runtime-inventory.port';
import {
  NETWORK_POLICY_TARGETS,
  type NetworkPolicyTargetsPort,
} from '../../network-policy/contracts/network-policy-targets.port';
import { NetworkPolicyTargetsModule } from '../../network-policy/network-policy-targets.module';
import { AndroidAppLifecycleJob } from './android-app-lifecycle-job.entity';
import { AndroidApplicationsRepository } from './android-applications.repository';
import { AndroidAppRuntimeSnapshotsRepository } from './android-app-runtime-snapshots.repository';
import { LifecycleJobsRepository } from './lifecycle-jobs.repository';

@Module({
  imports: [
    NetworkPolicyTargetsModule,
    TypeOrmModule.forFeature([AndroidApplication, AndroidAppLifecycleJob]),
  ],
  providers: [
    AndroidApplicationsRepository,
    AndroidAppRuntimeSnapshotsRepository,
    LifecycleJobsRepository,
    {
      provide: ANDROID_APPS_APK_REFERENCES,
      useExisting: AndroidApplicationsRepository,
    },
    {
      provide: ANDROID_APPS_IMAGE_REFERENCES,
      useExisting: AndroidApplicationsRepository,
    },
    {
      provide: ANDROID_APPS_RUNTIME_INVENTORY,
      useExisting: AndroidApplicationsRepository,
    },
  ],
  exports: [
    AndroidApplicationsRepository,
    AndroidAppRuntimeSnapshotsRepository,
    LifecycleJobsRepository,
    ANDROID_APPS_APK_REFERENCES,
    ANDROID_APPS_IMAGE_REFERENCES,
    ANDROID_APPS_RUNTIME_INVENTORY,
  ],
})
export class AndroidAppsPersistenceModule {
  constructor(
    @Inject(NETWORK_POLICY_TARGETS) targets: NetworkPolicyTargetsPort[],
    applications: AndroidApplicationsRepository,
  ) {
    targets.push(applications);
  }
}
