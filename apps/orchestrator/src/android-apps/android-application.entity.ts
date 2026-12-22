import { ApiProperty } from '@nestjs/swagger';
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
import { ApplicationProfileMode } from './contracts/application-profile-mode';
import {
  egressGatewayStates,
  type EgressGatewayState,
} from '../egress-gateways/contracts/egress-gateways.port';
import {
  applicationFailureCodes,
  applicationFailureOperations,
  type ApplicationFailureCode,
  type ApplicationFailureOperation,
} from './contracts/application-failure';
import {
  AndroidApplicationLifecycleStage,
  AndroidApplicationStatus,
} from './contracts/android-application-status';

export class AndroidImagePullProgress {
  @ApiProperty({ example: 'Downloading' })
  status!: string;

  @ApiProperty({ example: '120.5 MB' })
  current!: string;

  @ApiProperty({ example: '512 MB' })
  total!: string;

  @ApiProperty({
    type: String,
    example: 'sha256:abc123',
    nullable: true,
  })
  layerId!: string | null;

  @ApiProperty({ example: 23.5 })
  percent!: number;
}

export class AndroidApplicationFailureCause {
  @ApiProperty({ enum: applicationFailureCodes })
  code!: ApplicationFailureCode;

  @ApiProperty({ enum: applicationFailureOperations })
  operation!: ApplicationFailureOperation;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Raw engine or runtime detail. Diagnose access only.',
  })
  technical!: string | null;

  @ApiProperty({ example: '2026-05-15T20:40:00.000Z' })
  occurredAt!: string;
}

export class AndroidApplicationFailure {
  @ApiProperty({ enum: applicationFailureCodes })
  code!: ApplicationFailureCode;

  @ApiProperty({ enum: applicationFailureOperations })
  operation!: ApplicationFailureOperation;

  @ApiProperty({
    enum: AndroidApplicationLifecycleStage,
    nullable: true,
    description: 'The lifecycle stage the operation had reached.',
  })
  stage!: AndroidApplicationLifecycleStage | null;

  @ApiProperty({
    description: 'Whether repeating the operation can succeed unchanged.',
  })
  retryable!: boolean;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Raw engine or runtime detail. Diagnose access only.',
  })
  technical!: string | null;

  @ApiProperty({ type: Number, nullable: true })
  exitCode!: number | null;

  @ApiProperty({ example: '2026-05-15T20:40:00.000Z' })
  occurredAt!: string;

  @ApiProperty({ type: () => AndroidApplicationFailureCause, nullable: true })
  cause!: AndroidApplicationFailureCause | null;
}

/** The egress gateway a device's internet traffic goes through, with the gateway's current state. */
export class AndroidEgressRoute {
  @ApiProperty()
  gatewayId!: string;

  @ApiProperty({ example: 'Netherlands VPN' })
  gatewayName!: string;

  @ApiProperty({ enum: egressGatewayStates })
  state!: EgressGatewayState;
}

export class AndroidNetworkPolicyResult {
  @ApiProperty({ enum: ['applied', 'skipped', 'error'] })
  status!: 'applied' | 'skipped' | 'error';

  @ApiProperty({
    enum: [
      'applied',
      'apply_failed',
      'container_ip_unavailable',
      'container_not_created',
      'agent_unavailable',
      'unsupported_host',
      'policy_disabled',
      'unknown',
    ],
  })
  code!:
    | 'applied'
    | 'apply_failed'
    | 'container_ip_unavailable'
    | 'container_not_created'
    | 'agent_unavailable'
    | 'unsupported_host'
    | 'policy_disabled'
    | 'unknown';

  @ApiProperty()
  message!: string;

  @ApiProperty({ type: String, nullable: true })
  hint!: string | null;
}

export class AndroidApplicationStatusDetail {
  @ApiProperty({
    enum: [
      'queued',
      'image_checking',
      'image_pulling',
      'volume_creating',
      'network_creating',
      'orchestrator_network_connecting',
      'container_creating',
      'container_starting',
      'android_booting',
      'apk_installing',
      'ready',
      'stopping',
      'stopped',
      'stopped_recreate_required',
      'removing',
      'removed',
      'error',
      'unknown',
    ],
  })
  code!:
    | 'queued'
    | 'image_checking'
    | 'image_pulling'
    | 'volume_creating'
    | 'network_creating'
    | 'orchestrator_network_connecting'
    | 'container_creating'
    | 'container_starting'
    | 'android_booting'
    | 'apk_installing'
    | 'ready'
    | 'stopping'
    | 'stopped'
    | 'stopped_recreate_required'
    | 'removing'
    | 'removed'
    | 'error'
    | 'unknown';

  @ApiProperty()
  title!: string;

  @ApiProperty({ type: String, nullable: true })
  description!: string | null;

  @ApiProperty({ enum: ['neutral', 'progress', 'success', 'warning', 'error'] })
  tone!: 'neutral' | 'progress' | 'success' | 'warning' | 'error';
}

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

  @Column({ default: AndroidApplicationStatus.Provisioning })
  status!: AndroidApplicationStatus;

  @Column({ default: AndroidApplicationLifecycleStage.Queued })
  lifecycleStage!: AndroidApplicationLifecycleStage;

  @Column({ type: 'text', nullable: true })
  statusMessage!: string | null;

  statusDetail!: AndroidApplicationStatusDetail | null;

  @Column()
  containerImage!: string;

  @Column({ default: 'generic' })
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

  @Column({ default: ApplicationProfileMode.Persistent })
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

  networkPolicyResult!: AndroidNetworkPolicyResult | null;

  @Column({ type: 'datetime', nullable: true })
  networkPolicyAppliedAt!: Date | null;

  /** The egress gateway the device's internet traffic goes through; null is Direct. */
  @Column({ type: 'varchar', nullable: true })
  egressGatewayId!: string | null;

  /** Read model: the route with its gateway's name and state, set by the query service. */
  egressRoute?: AndroidEgressRoute | null;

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

  @Column({ default: viewerTransport.WebRTC })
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
  failure!: AndroidApplicationFailure | null;

  imagePullProgress!: AndroidImagePullProgress | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
