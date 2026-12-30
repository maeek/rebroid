import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  In,
  IsNull,
  LessThan,
  MoreThanOrEqual,
  Not,
  Or,
  Repository,
  type EntityManager,
} from 'typeorm';
import { AndroidApplication } from '../android-application.entity';
import type {
  ApplicationNavigationQuery,
  ApplicationOwnerQuery,
  ApplicationSummariesQuery,
} from './android-application-queries';
import type { AndroidRuntimeIdentity } from './android-runtime-identity';
import type { AndroidAppsApkReferencesPort } from '../contracts/android-apps-apk-references.port';
import type {
  AndroidAppImageReference,
  AndroidAppsImageReferencesPort,
} from '../contracts/android-apps-image-references.port';
import { AndroidApplicationStatus } from '../contracts/android-application-status';
import type {
  NetworkPolicyTargetsPort,
  RestrictedRuntimePolicyTarget,
} from '../../network-policy/contracts/network-policy-targets.port';

const applicationNavigationColumns = {
  id: true,
  kind: true,
  name: true,
  ownerUserId: true,
  status: true,
  lifecycleStage: true,
  // Read to derive the configured display size.
  runtimeKind: true,
  containerArgs: true,
} as const;

type ViewerRuntime = Pick<
  AndroidApplication,
  'id' | 'containerId' | 'lastStartedAt'
>;
type NetworkPolicyState = Pick<
  AndroidApplication,
  'networkPolicyStatus' | 'networkPolicyMessage' | 'networkPolicyAppliedAt'
>;
export type RuntimePreparationFields = Pick<
  AndroidApplication,
  | 'containerArgs'
  | 'containerId'
  | 'lifecycleStage'
  | 'lastStoppedAt'
  | 'profileMode'
  | 'profileName'
  | 'provisioningCompletedAt'
  | 'recreateContainerOnNextStart'
  | 'savedProfilesJson'
  | 'status'
  | 'statusMessage'
  | 'volumeName'
>;

@Injectable()
export class AndroidApplicationsRepository
  implements
    AndroidAppsApkReferencesPort,
    AndroidAppsImageReferencesPort,
    NetworkPolicyTargetsPort
{
  constructor(
    @InjectRepository(AndroidApplication)
    private readonly applications: Repository<AndroidApplication>,
  ) {}

  create(values: Partial<AndroidApplication>) {
    return this.applications.create(values);
  }

  // Lifecycle transitions read and write applications in the caller's transaction.

  findByIdIn(manager: EntityManager, id: string) {
    return applicationRows(manager).findOneBy({ id });
  }

  findByIdOrFailIn(manager: EntityManager, id: string) {
    return applicationRows(manager).findOneByOrFail({ id });
  }

  saveIn(manager: EntityManager, app: AndroidApplication) {
    return applicationRows(manager).save(app);
  }

  updateIn(
    manager: EntityManager,
    id: string,
    patch: Parameters<Repository<AndroidApplication>['update']>[1],
  ) {
    return applicationRows(manager).update(id, patch);
  }

  deleteIn(manager: EntityManager, id: string) {
    return applicationRows(manager).delete(id);
  }

  updateRuntimePreparation(
    id: string,
    changes: Partial<RuntimePreparationFields>,
  ) {
    return this.applications.update(
      {
        id,
        status: Not(
          In([
            AndroidApplicationStatus.Removing,
            AndroidApplicationStatus.Removed,
          ]),
        ),
      },
      changes,
    );
  }

  updateApkPackageName(applicationId: string, apkPackageName: string) {
    return this.applications.update(applicationId, { apkPackageName });
  }

  updateReconciledRuntime(
    previous: AndroidApplication,
    next: AndroidApplication,
  ) {
    return this.applications.update(
      {
        id: previous.id,
        status: previous.status,
        lifecycleStage: previous.lifecycleStage,
        containerId: previous.containerId ?? IsNull(),
        lastStartedAt: previous.lastStartedAt ?? IsNull(),
      },
      {
        status: next.status,
        lifecycleStage: next.lifecycleStage,
        statusMessage: next.statusMessage,
        failure: next.failure,
        containerId: next.containerId,
        lastStartedAt: next.lastStartedAt,
        lastStoppedAt: next.lastStoppedAt,
      },
    );
  }

  updateNetworkPolicyState(
    applicationId: string,
    patch: NetworkPolicyState &
      Partial<Pick<AndroidApplication, 'lastStartedAt'>>,
  ) {
    return this.applications.update(applicationId, patch);
  }

  findOwnedViewerActivityRuntime(id: string, ownerUserId: string) {
    return this.applications.findOne({
      where: { id, ownerUserId },
      select: {
        id: true,
        ownerUserId: true,
        status: true,
        containerId: true,
        lastStartedAt: true,
        lastScrcpyActivityAt: true,
      },
    });
  }

  updateViewerActivity(
    runtime: ViewerRuntime,
    observedAt: Date,
    ownerUserId?: string,
  ) {
    return this.applications.update(
      {
        ...this.runningViewerRuntime(runtime),
        ...(ownerUserId !== undefined && { ownerUserId }),
        lastScrcpyActivityAt: Or(IsNull(), LessThan(observedAt)),
      },
      { lastScrcpyActivityAt: observedAt },
    );
  }

  /** Notes that something other than a viewer uses the running device. */
  noteUse(id: string, ownerUserId: string, at: Date) {
    return this.applications.update(
      {
        id,
        ownerUserId,
        status: AndroidApplicationStatus.Running,
        lastScrcpyActivityAt: Or(IsNull(), LessThan(at)),
      },
      { lastScrcpyActivityAt: at },
    );
  }

  updateViewerNetworkPolicyState(
    runtime: ViewerRuntime &
      Pick<
        AndroidApplication,
        | 'networkPolicyEnabled'
        | 'networkPolicyAllowCidrs'
        | 'networkPolicyAllowInternet'
        | 'networkPolicyRevision'
        | 'networkName'
        | 'egressGatewayId'
      >,
    patch: NetworkPolicyState,
  ) {
    return this.applications.update(
      {
        ...this.runningViewerRuntime(runtime),
        egressGatewayId: runtime.egressGatewayId ?? IsNull(),
        networkPolicyEnabled: runtime.networkPolicyEnabled,
        networkPolicyAllowCidrs: runtime.networkPolicyAllowCidrs,
        networkPolicyAllowInternet: runtime.networkPolicyAllowInternet,
        networkPolicyRevision: runtime.networkPolicyRevision,
        networkName: runtime.networkName,
      },
      patch,
    );
  }

  private runningViewerRuntime(runtime: ViewerRuntime) {
    return {
      id: runtime.id,
      status: AndroidApplicationStatus.Running,
      containerId: runtime.containerId ?? IsNull(),
      lastStartedAt: runtime.lastStartedAt ?? IsNull(),
    };
  }

  /** Sets the device's egress gateway (null is Direct) as a policy change; refused while it is starting. */
  updateEgressRoute(applicationId: string, egressGatewayId: string | null) {
    return this.applications.update(
      { id: applicationId, status: Not(AndroidApplicationStatus.Provisioning) },
      {
        egressGatewayId,
        networkPolicyRevision: () => '"networkPolicyRevision" + 1',
        networkPolicyStatus: null,
        networkPolicyMessage: null,
        networkPolicyAppliedAt: null,
      },
    );
  }

  /** Running devices routed through the gateway. */
  async findRunningIdsByEgressGateway(egressGatewayId: string) {
    const rows = await this.applications.find({
      select: { id: true },
      where: {
        egressGatewayId,
        status: AndroidApplicationStatus.Running,
        containerId: Not(IsNull()),
      },
      order: { id: 'ASC' },
    });
    return rows.map(({ id }) => id);
  }

  /** Devices routed through the gateway, or through any gateway when none is given, by name. */
  async listEgressRouted(egressGatewayId?: string) {
    const rows = await this.applications.find({
      select: { id: true, name: true },
      where: { egressGatewayId: egressGatewayId ?? Not(IsNull()) },
      order: { name: 'ASC', id: 'ASC' },
    });
    return rows.map(({ id, name }) => ({ id, name }));
  }

  /** Each owner of a device routed through the gateway once; null stands for devices without one. */
  async findEgressRoutedOwners(egressGatewayId: string) {
    const rows = await this.applications
      .createQueryBuilder('app')
      .select('app.ownerUserId', 'ownerUserId')
      .distinct(true)
      .where('app.egressGatewayId = :egressGatewayId', { egressGatewayId })
      .getRawMany<{ ownerUserId: string | null }>();
    return rows.map(({ ownerUserId }) => ownerUserId);
  }

  /** Routed device counts by gateway id; gateways without devices are absent. */
  async countEgressRouted() {
    const rows = await this.applications
      .createQueryBuilder('app')
      .select('app.egressGatewayId', 'gatewayId')
      .addSelect('COUNT(*)', 'count')
      .where('app.egressGatewayId IS NOT NULL')
      .groupBy('app.egressGatewayId')
      .getRawMany<{ gatewayId: string; count: number | string }>();
    return new Map(rows.map((row) => [row.gatewayId, Number(row.count)]));
  }

  /** Ids and names of the devices that still exist. */
  async findDeviceNames(ids: readonly string[]) {
    if (!ids.length) return [];
    const rows = await this.applications.find({
      select: { id: true, name: true },
      where: { id: In([...ids]) },
      order: { name: 'ASC', id: 'ASC' },
    });
    return rows.map(({ id, name }) => ({ id, name }));
  }

  updateNetworkPolicyConfiguration(
    applicationId: string,
    patch: Partial<
      Pick<
        AndroidApplication,
        | 'networkPolicyEnabled'
        | 'networkPolicyAllowCidrs'
        | 'networkPolicyAllowInternet'
      >
    >,
  ) {
    return this.applications.update(
      { id: applicationId, status: Not(AndroidApplicationStatus.Provisioning) },
      {
        ...patch,
        networkPolicyRevision: () => '"networkPolicyRevision" + 1',
        networkPolicyStatus: null,
        networkPolicyMessage: null,
        networkPolicyAppliedAt: null,
      },
    );
  }

  findForList(query: ApplicationOwnerQuery) {
    return this.applications.find({
      where: query.ownerUserId ? { ownerUserId: query.ownerUserId } : {},
      order: { createdAt: 'DESC' },
    });
  }

  findOwnedRunningSnapshotTargets(): Promise<AndroidRuntimeIdentity[]> {
    return this.applications.find({
      select: {
        id: true,
        ownerUserId: true,
        containerId: true,
        lastStartedAt: true,
        profileMode: true,
        profileName: true,
        containerName: true,
        networkName: true,
        adbPort: true,
      },
      where: {
        status: AndroidApplicationStatus.Running,
        ownerUserId: Not(IsNull()),
        containerId: Not(IsNull()),
      },
    });
  }

  findRunningWithInactivityTimeout() {
    return this.applications.find({
      select: {
        id: true,
        containerId: true,
        lastStartedAt: true,
        lastScrcpyActivityAt: true,
        inactivityTimeoutSeconds: true,
      },
      where: {
        status: AndroidApplicationStatus.Running,
        inactivityTimeoutSeconds: MoreThanOrEqual(0),
      },
    });
  }

  findForGallery(query: ApplicationOwnerQuery) {
    return this.applications.find({
      select: {
        ...applicationNavigationColumns,
        containerImage: true,
        apkPackageName: true,
        uploadedApkId: true,
        apkOriginalName: true,
        updatedAt: true,
        egressGatewayId: true,
      },
      where: query.ownerUserId ? { ownerUserId: query.ownerUserId } : {},
      order: { createdAt: 'DESC' },
    });
  }

  findForNavigation(query: ApplicationNavigationQuery) {
    const owner = query.ownerUserId ? { ownerUserId: query.ownerUserId } : {};
    const candidates = [];
    if (query.applicationIds.length) {
      const excluded = new Set(query.excludeIds);
      const ids = query.applicationIds.filter((id) => !excluded.has(id));
      if (ids.length) candidates.push({ ...owner, id: In(ids) });
    }
    if (query.includeRunning) {
      candidates.push({
        ...owner,
        status: AndroidApplicationStatus.Running,
        ...(query.excludeIds?.length && { id: Not(In(query.excludeIds)) }),
      });
    }
    if (!candidates.length) return Promise.resolve([]);
    return this.applications.find({
      select: applicationNavigationColumns,
      where: candidates,
    });
  }

  findForSummaries(query: ApplicationSummariesQuery) {
    const owner = query.ownerUserId ? { ownerUserId: query.ownerUserId } : {};
    const candidates = [];
    if (query.applicationIds?.length) {
      candidates.push({ ...owner, id: In(query.applicationIds) });
    }
    if (query.includeRunning) {
      candidates.push({ ...owner, status: AndroidApplicationStatus.Running });
    }

    return this.applications.find({
      select: {
        id: true,
        kind: true,
        name: true,
        ownerUserId: true,
        status: true,
        lifecycleStage: true,
        apkPackageName: true,
        statusMessage: true,
        failure: true,
        containerImage: true,
        containerArgs: true,
        containerName: true,
        volumeName: true,
        networkName: true,
        recreateContainerOnNextStart: true,
        provisioningStartedAt: true,
        provisioningCompletedAt: true,
        lastStartedAt: true,
        egressGatewayId: true,
      },
      where: candidates.length ? candidates : owner,
      order: { createdAt: 'DESC' },
    });
  }

  findAll() {
    return this.applications.find();
  }

  findById(id: string) {
    return this.applications.findOneBy({ id });
  }

  findViewerRuntime(id: string) {
    return this.applications.findOne({
      where: { id },
      select: {
        id: true,
        kind: true,
        ownerUserId: true,
        status: true,
        containerId: true,
      },
    });
  }

  findOwnerAppNames(ownerUserId: string | null) {
    return this.applications.find({
      select: { id: true, name: true },
      where: { ownerUserId: ownerUserId ?? IsNull() },
    });
  }

  async findExistingIds(ids: string[]) {
    if (!ids.length) {
      return new Set<string>();
    }

    const applications = await this.applications.find({
      select: { id: true },
      where: { id: In(ids) },
    });
    return new Set(applications.map((app) => app.id));
  }

  async findRestrictedRuntimePolicyTargets(
    applicationIds?: string[],
  ): Promise<RestrictedRuntimePolicyTarget[]> {
    const applications = await this.applications.find({
      select: {
        id: true,
        containerId: true,
        networkName: true,
        networkPolicyEnabled: true,
        networkPolicyAllowCidrs: true,
        networkPolicyAllowInternet: true,
        networkPolicyRevision: true,
        egressGatewayId: true,
      },
      // Restricted devices, and devices routed through an egress gateway in any access mode.
      where: [
        {
          ...(applicationIds ? { id: In(applicationIds) } : {}),
          containerId: Not(IsNull()),
          networkPolicyEnabled: true,
        },
        {
          ...(applicationIds ? { id: In(applicationIds) } : {}),
          containerId: Not(IsNull()),
          egressGatewayId: Not(IsNull()),
        },
      ],
    });
    return applications.flatMap((app) =>
      app.containerId === null
        ? []
        : [
            {
              id: app.id,
              containerId: app.containerId,
              networkName: app.networkName,
              networkPolicyEnabled: app.networkPolicyEnabled,
              networkPolicyAllowCidrs: app.networkPolicyAllowCidrs,
              networkPolicyAllowInternet: app.networkPolicyAllowInternet,
              networkPolicyRevision: app.networkPolicyRevision,
              egressGatewayId: app.egressGatewayId,
            },
          ],
    );
  }

  listContainerImageReferences(): Promise<AndroidAppImageReference[]> {
    return this.applications.find({
      select: { id: true, name: true, containerImage: true },
      order: { name: 'ASC' },
    });
  }

  /**
   * The images that devices are set to start from, also while they have no
   * container: as they are named, and the digest or id in that name.
   */
  async imagesInUse(): Promise<ReadonlySet<string>> {
    const devices = await this.listContainerImageReferences();
    return new Set(
      devices.flatMap(({ containerImage }) => {
        const name = containerImage.trim();
        return name ? [name, ...(/sha256:[0-9a-f]{64}$/.exec(name) ?? [])] : [];
      }),
    );
  }

  countUsingUploadedApk(uploadedApkId: string) {
    return this.applications.countBy({ uploadedApkId });
  }

  listUploadedApkReferences() {
    return this.applications.find({
      select: { id: true, name: true, uploadedApkId: true },
      where: { uploadedApkId: Not(IsNull()) },
    });
  }

  async findReferencedUploadedApkIds(uploadedApkIds: string[]) {
    if (!uploadedApkIds.length) {
      return new Set<string>();
    }

    const applications = await this.applications.find({
      select: { uploadedApkId: true },
      where: { uploadedApkId: In(uploadedApkIds) },
    });
    return new Set(
      applications
        .map((app) => app.uploadedApkId)
        .filter((id): id is string => Boolean(id)),
    );
  }
}

const applicationRows = (manager: EntityManager) =>
  manager.getRepository(AndroidApplication);
