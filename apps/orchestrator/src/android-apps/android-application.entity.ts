import {
  managedAndroidDeviceKind,
  type ManagedAndroidDeviceKind,
} from '@rebroid/core/android/android-device';
import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { RuntimeImageKind } from '@rebroid/core/android/redroid-runtime';
import {
  viewerTransport,
  type ViewerTransport,
} from '@rebroid/core/android/viewer-control';
import type {
  AndroidDeviceFailure,
  AndroidDeviceStatusDetail,
  AndroidImagePullProgress,
} from '@rebroid/core/contracts/android-devices';
import type {
  EgressRoute,
  NetworkPolicyResult,
} from '@rebroid/core/contracts/shared-answers';
import { ApplicationProfileMode } from './contracts/application-profile-mode';
import {
  AndroidApplicationLifecycleStage,
  AndroidApplicationStatus,
} from './contracts/android-application-status';

export type {
  AndroidDeviceFailure as AndroidApplicationFailure,
  AndroidDeviceStatusDetail as AndroidApplicationStatusDetail,
  AndroidImagePullProgress,
} from '@rebroid/core/contracts/android-devices';
export type { NetworkPolicyResult as AndroidNetworkPolicyResult } from '@rebroid/core/contracts/shared-answers';

@Entity({ name: 'android_devices' })
export class AndroidApplication {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', default: managedAndroidDeviceKind })
  kind: ManagedAndroidDeviceKind = managedAndroidDeviceKind;

  @Column()
  name!: string;

  @Column({ type: 'text', nullable: true })
  ownerUserId!: string | null;

  @Column({ type: 'varchar', default: AndroidApplicationStatus.Provisioning })
  status!: AndroidApplicationStatus;

  @Column({ type: 'varchar', default: AndroidApplicationLifecycleStage.Queued })
  lifecycleStage!: AndroidApplicationLifecycleStage;

  @Column({ type: 'text', nullable: true })
  statusMessage!: string | null;

  statusDetail!: AndroidDeviceStatusDetail | null;

  @Column()
  containerImage!: string;

  @Column({ type: 'varchar', default: 'generic' })
  runtimeKind!: RuntimeImageKind;

  @Column()
  containerName!: string;

  @Column({ type: 'text', nullable: true })
  containerId!: string | null;

  @Column({ type: 'simple-json', nullable: true })
  appliedRendering!:
    | (import('@rebroid/core/android/redroid-runtime').AndroidRenderingSettings & {
        containerId: string;
      })
    | null;

  @Column()
  networkName!: string;

  @Column()
  volumeName!: string;

  @Column({ type: 'varchar', default: ApplicationProfileMode.Persistent })
  profileMode!: ApplicationProfileMode;

  @Column({ type: 'text', nullable: true })
  profileName!: string | null;

  @Column({ type: 'text', default: '[]' })
  savedProfilesJson!: string;

  @Column({ type: 'integer', nullable: true })
  memoryLimitMb!: number | null;

  @Column({ type: 'real', nullable: true })
  cpuLimitCpus!: number | null;

  @Column({ type: 'text', nullable: true })
  containerArgs!: string | null;

  @Column({ default: false })
  recreateContainerOnNextStart!: boolean;

  @Column({ default: false })
  removeDataOnRemoval!: boolean;

  @Column({ default: true })
  networkPolicyEnabled!: boolean;

  @Column({ type: 'text', default: '[]' })
  networkPolicyAllowCidrs!: string;

  @Column({ default: false })
  networkPolicyAllowInternet!: boolean;

  @Column({ type: 'integer', default: 0 })
  networkPolicyRevision!: number;

  @Column({ type: 'text', nullable: true })
  networkPolicyStatus!: string | null;

  @Column({ type: 'text', nullable: true })
  networkPolicyMessage!: string | null;

  networkPolicyResult!: NetworkPolicyResult | null;

  @Column({ type: 'datetime', nullable: true })
  networkPolicyAppliedAt!: Date | null;

  /** The egress gateway the device's internet traffic goes through; null is Direct. */
  @Column({ type: 'varchar', nullable: true })
  egressGatewayId!: string | null;

  /** Read model: the route with its gateway's name and state, set by the query service. */
  egressRoute?: EgressRoute | null;

  /** The device's fixed IPv4 address on its per-app network, when that network is pinned. */
  @Column({ type: 'text', nullable: true })
  networkIp!: string | null;

  @Column({ type: 'text', nullable: true })
  apkFilePath!: string | null;

  @Column({ type: 'text', nullable: true })
  apkOriginalName!: string | null;

  @Column({ type: 'text', nullable: true })
  apkPackageName!: string | null;

  @Column({ type: 'text', nullable: true })
  uploadedApkId!: string | null;

  @Column({ type: 'varchar', default: viewerTransport.WebRTC })
  scrcpyTransport!: ViewerTransport;

  @Column({ default: 5555 })
  adbPort!: number;

  @Column({ default: 900 })
  inactivityTimeoutSeconds!: number;

  @Column({ type: 'datetime', nullable: true })
  lastScrcpyActivityAt!: Date | null;

  @Column({ type: 'datetime', nullable: true })
  lastStartedAt!: Date | null;

  @Column({ type: 'datetime', nullable: true })
  lastStoppedAt!: Date | null;

  @Column({ type: 'datetime', nullable: true })
  provisioningStartedAt!: Date | null;

  @Column({ type: 'datetime', nullable: true })
  provisioningCompletedAt!: Date | null;

  @Column({ type: 'simple-json', nullable: true })
  failure!: AndroidDeviceFailure | null;

  imagePullProgress!: AndroidImagePullProgress | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
