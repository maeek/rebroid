import type { ConfigService } from '@nestjs/config';
import os from 'node:os';
import { orchestratorMigrations } from '../../database/migrations';
import { SerializedSqliteDataSource } from '../../database/serialized-sqlite-data-source';
import type { DockerImageRuntimePort } from '../../docker/contracts/docker-image-runtime.port';
import {
  type FeatureFlagKey,
  featureFlagKeys,
} from '../../feature-flags/feature-flag.registry';
import {
  FeatureDisabledException,
  type FeatureFlagsService,
} from '../../feature-flags/feature-flags.service';
import { FakeHostDisk } from '../../host-disk/testing/fake-host-disk';
import { InstanceAdmissionService } from '../../instance-admission/instance-admission.service';
import type { NetworkPolicyService } from '../../network-policy/services/network-policy.service';
import type { AppliedNetworkPolicy } from '../../network-policy/types/network-policy.types';
import { OpenMachineLedger } from '../../open-machine-ledger/open-machine-ledger';
import { WorkspaceCatalogService } from '../catalog/workspace-catalog.service';
import { ContainerWorkspacesService } from '../lifecycle/container-workspaces.service';
import { WorkspaceChanges } from '../lifecycle/workspace-changes';
import { WorkspaceFeatureShutdownService } from '../lifecycle/workspace-feature-shutdown.service';
import { WorkspaceQuotaService } from '../lifecycle/workspace-quota.service';
import { WorkspaceStatus } from '../lifecycle/workspace-status';
import { WorkspaceViews } from '../lifecycle/workspace-views';
import { WorkspaceWatchService } from '../lifecycle/workspace-watch.service';
import { ContainerWorkspace } from '../persistence/container-workspace.entity';
import { ContainerWorkspacesRepository } from '../persistence/container-workspaces.repository';
import { WorkspaceRuntimeService } from '../runtime/workspace-runtime.service';
import type { Caller } from '../scope/caller';
import { CONTAINER_WORKSPACES_FEATURE } from '../workspace-kind';
import { FakeManagedContainers } from './fake-managed-containers';

export const alice: Caller = { userId: 'alice', scope: 'owner' };
export const bob: Caller = { userId: 'bob', scope: 'owner' };
export const admin: Caller = { userId: 'admin', scope: 'all' };

export interface WorkspaceSettings {
  maxPerUser: number;
  maxOpen: number;
  maxCpus: number;
  maxMemoryMb: number;
  idleMinutes: number;
  allowLan: boolean;
  workspaceSubnets: string[];
}

const defaults: WorkspaceSettings = {
  maxPerUser: 10,
  maxOpen: 3,
  maxCpus: 4,
  maxMemoryMb: 8_192,
  idleMinutes: 60,
  allowLan: false,
  workspaceSubnets: ['10.213.0.0/16'],
};

/** The firewall, as the calls it gets, in one list with those of the engine. */
class FakeFirewall {
  /** What `apply` answers. */
  answer: AppliedNetworkPolicy = { status: 'applied', message: 'Applied.' };
  guardFails = false;
  readonly targets: object[] = [];

  constructor(readonly calls: string[]) {}

  async guardStartup(target: object) {
    this.targets.push(target);
    if (this.guardFails) throw new Error('The agent does not answer.');
    this.calls.push('guard');
    return { token: 'guard-token', warning: null };
  }

  async apply(target: object) {
    this.targets.push(target);
    this.calls.push(`apply policy: ${this.answer.status}`);
    return this.answer;
  }

  async releaseStartupGuard() {
    this.calls.push('release guard');
  }

  async removeStartupGuard() {
    this.calls.push('remove guard');
  }

  async remove() {
    this.calls.push('remove policy');
  }
}

/** An engine that pulls an image as soon as it is asked, unless `hold` keeps it waiting. */
class FakeImages {
  readonly present = new Set<string>();
  readonly pulled: string[] = [];
  hold: Promise<void> = Promise.resolve();
  failure: Error | null = null;

  async imageExists(image: string) {
    return this.present.has(image);
  }

  async pullImage(
    ...[image, onProgress, onPhase]: Parameters<
      DockerImageRuntimePort['pullImage']
    >
  ) {
    this.pulled.push(image);
    onPhase?.('contacting-registry');
    onProgress?.('Pulling fs layer aaaaaaaaaaaa');
    await this.hold;
    if (this.failure) throw this.failure;
    this.present.add(image);
  }
}

/** The real domain over an in-memory database, with a fake engine, firewall and image store. */
export const openWorkspaceWorld = async (
  overrides: Partial<WorkspaceSettings> = {},
) => {
  const { workspaceSubnets, ...settings } = { ...defaults, ...overrides };
  const values: Record<string, unknown> = {
    'app.docker.resourcePrefix': 'rebroid',
    'app.streamRelay.workspaceSubnets': workspaceSubnets,
    'app.containerWorkspaces': settings,
    ...Object.fromEntries(
      Object.entries(settings).map(([key, value]) => [
        `app.containerWorkspaces.${key}`,
        value,
      ]),
    ),
  };
  const config = {
    getOrThrow: (key: string) => {
      if (!(key in values)) throw new Error(`No setting ${key}.`);
      return values[key];
    },
  } as unknown as ConfigService;

  const enabled = new Set<FeatureFlagKey>([
    CONTAINER_WORKSPACES_FEATURE,
    'feature.docker',
    'feature.firewall',
    'feature.resource-quota',
  ]);
  const missing = new Set<FeatureFlagKey>();
  const featureListeners = new Set<() => void>();
  const features = {
    isEnabled: (key: FeatureFlagKey) => enabled.has(key) && !missing.has(key),
    isInstalled: (key: FeatureFlagKey) => !missing.has(key),
    getManifest: () => ({
      revision: 1,
      features: featureFlagKeys.map((key) => ({
        key,
        enabled: enabled.has(key),
      })),
    }),
    assertEnabled: (key: FeatureFlagKey) => {
      if (!enabled.has(key)) throw new FeatureDisabledException(key);
    },
    subscribe: (listener: () => void) => {
      featureListeners.add(listener);
      return () => featureListeners.delete(listener);
    },
    registerShutdownHandler: () => () => undefined,
  } as unknown as FeatureFlagsService;

  const db = await new SerializedSqliteDataSource({
    type: 'better-sqlite3',
    database: ':memory:',
    migrations: orchestratorMigrations,
    migrationsRun: true,
    entities: [ContainerWorkspace],
  }).initialize();
  const containers = new FakeManagedContainers();
  const firewall = new FakeFirewall(containers.calls);
  const images = new FakeImages();
  const gibibyte = 1024 ** 3;
  const host = { memoryBytes: 64 * gibibyte, freeBytes: 32 * gibibyte };
  const freemem = jest
    .spyOn(os, 'freemem')
    .mockImplementation(() => host.freeBytes);
  const ledger = new OpenMachineLedger(features);
  const admission = new InstanceAdmissionService();
  const disk = new FakeHostDisk();
  const rows = new ContainerWorkspacesRepository(
    db.getRepository(ContainerWorkspace),
  );
  const quota = new WorkspaceQuotaService(
    config,
    ledger,
    {
      hostCapacity: async () => {
        // The same silence as for the containers.
        if (containers.silent) await containers.list();
        const { memoryBytes } = host;
        return { memoryBytes, cpuCores: 16, dockerRootDir: null };
      },
    },
    rows,
  );

  /** What one process holds in memory. A second one stands for Rebroid after a restart. */
  const startProcess = () => {
    const status = new WorkspaceStatus();
    const views = new WorkspaceViews(rows, status, features, containers);
    const changes = new WorkspaceChanges(rows, views);
    const runtime = new WorkspaceRuntimeService(
      config,
      containers,
      images as unknown as DockerImageRuntimePort,
      firewall as unknown as NetworkPolicyService,
      features,
    );
    const workspaces = new ContainerWorkspacesService(
      config,
      rows,
      quota,
      runtime,
      status,
      views,
      changes,
      features,
      containers,
      admission,
      disk,
    );
    const watch = new WorkspaceWatchService(
      config,
      features,
      rows,
      workspaces,
      runtime,
      status,
      views,
      changes,
    );
    const shutdown = new WorkspaceFeatureShutdownService(
      features,
      rows,
      workspaces,
      runtime,
      status,
    );
    const catalog = new WorkspaceCatalogService(config, quota, runtime, {
      installed: true,
    });
    return {
      status,
      views,
      changes,
      runtime,
      workspaces,
      watch,
      shutdown,
      catalog,
      /** Waits for the change the workspace is in, and answers whether it worked. */
      settled: async (id: string) => (await status.operation(id)?.done) ?? true,
    };
  };

  return {
    ...startProcess(),
    startProcess,
    db,
    rows,
    containers,
    firewall,
    images,
    host,
    ledger,
    admission,
    disk,
    features,
    /** Turns a feature on or off, and tells who listens. */
    setFeature: (key: FeatureFlagKey, on: boolean) => {
      if (on) enabled.add(key);
      else enabled.delete(key);
      for (const listener of featureListeners) listener();
    },
    /** Whether the deployment lacks what a feature needs, as when its service is down. */
    setMissing: (key: FeatureFlagKey, isMissing: boolean) => {
      if (isMissing) missing.add(key);
      else missing.delete(key);
      for (const listener of featureListeners) listener();
    },
    close: async () => {
      freemem.mockRestore();
      await db.destroy();
    },
  };
};

export type WorkspaceWorld = Awaited<ReturnType<typeof openWorkspaceWorld>>;
