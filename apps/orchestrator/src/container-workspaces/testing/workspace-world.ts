import { vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import { workspaceNetworkOf } from '@rebroid/core/container-workspaces/network';
import type { CreateContainerWorkspace } from '@rebroid/core/contracts/container-workspaces';
import { randomUUID } from 'node:crypto';
import { syncBuiltinESMExports } from 'node:module';
import os from 'node:os';
import { setWorkflowKeyring } from '../../database/workflow-keyring';
import type { DockerImageRuntimePort } from '../../docker/contracts/docker-image-runtime.port';
import type { LocalEnginePort } from '../../docker/contracts/local-engine.port';
import {
  AGENTS_FEATURE,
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
import { findWorkspaceImage } from '../catalog/workspace-images';
import { OfferedImages } from '../catalog/offered-images.service';
import { WorkspaceCatalogService } from '../catalog/workspace-catalog.service';
import { WorkspaceHosts } from '../hosts/workspace-hosts.service';
import { WorkspacePlacement } from '../hosts/workspace-placement.service';
import { ContainerWorkspacesService } from '../lifecycle/container-workspaces.service';
import { WorkspaceChanges } from '../lifecycle/workspace-changes';
import { WorkspaceEgressRoutesService } from '../lifecycle/workspace-egress-routes.service';
import { WorkspaceFeatureShutdownService } from '../lifecycle/workspace-feature-shutdown.service';
import { WorkspaceQuotaService } from '../lifecycle/workspace-quota.service';
import { WorkspaceStatus } from '../lifecycle/workspace-status';
import { WorkspaceViews } from '../lifecycle/workspace-views';
import { WorkspaceWatchService } from '../lifecycle/workspace-watch.service';
import { ContainerWorkspace } from '../persistence/container-workspace.entity';
import { ContainerWorkspacesRepository } from '../persistence/container-workspaces.repository';
import { WorkspaceRegistriesRepository } from '../persistence/workspace-registries.repository';
import { WorkspaceRegistryRow } from '../persistence/workspace-registry.entity';
import { WorkspaceTemplate } from '../persistence/workspace-template.entity';
import { WorkspaceTemplatesRepository } from '../persistence/workspace-templates.repository';
import { WorkspaceRuntimeService } from '../runtime/workspace-runtime.service';
import { findFreeSubnet } from '../runtime/workspace-subnets';
import type { Caller } from '../scope/caller';
import { settingsColumns } from '../templates/template-settings';
import { WorkspaceStartPlans } from '../templates/workspace-start-plans.service';
import { WorkspaceTemplateRules } from '../templates/workspace-template-rules.service';
import { WorkspaceTemplatesService } from '../templates/workspace-templates.service';
import { CONTAINER_WORKSPACES_FEATURE } from '../workspace-kind';
import { WorkspaceRegistriesService } from '../registries/workspace-registries.service';
import { FakeEgressGateways } from './fake-egress-gateways';
import { FakeManagedContainers } from './fake-managed-containers';
import { FakeWorkspaceAgents } from './fake-workspace-agents';
import { type TemplateChanges, templateRequest } from './template-request';
import { openTestDatabase } from '../../database/testing/open-test-database';
import { openZones } from '../../zones/testing/open-zones';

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
  /** Null for a routed workspace, whose whole policy is in place before it starts. */
  guardToken: string | null = 'guard-token';
  readonly targets: object[] = [];

  constructor(readonly calls: string[]) {}

  async guardStartup(target: object) {
    this.targets.push(target);
    if (this.guardFails) throw new Error('The agent does not answer.');
    this.calls.push('guard');
    return { token: this.guardToken, warning: null };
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

  async reconcile() {
    this.calls.push('reconcile');
  }
}

/** An engine that pulls an image as soon as it is asked, unless `hold` keeps it waiting. */
class FakeImages {
  readonly present = new Set<string>();
  readonly pulled: string[] = [];
  hold: Promise<void> = Promise.resolve();
  failure: Error | null = null;
  /** What an administrator's own image has inside. */
  inside: {
    env?: string[];
    labels?: Record<string, string>;
    digests?: string[];
    history?: string[];
  } = {};

  async imageExists(image: string) {
    return this.present.has(image);
  }

  async inspectImage(_image: string) {
    const { env, labels, digests } = this.inside;
    return { Config: { Env: env, Labels: labels }, RepoDigests: digests };
  }

  async imageHistory(_image: string) {
    return this.inside.history ?? [];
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
  zones = openZones(),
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
    runWithStableFlags: <T>(run: () => Promise<T>) => run(),
  } as unknown as FeatureFlagsService;

  setWorkflowKeyring('a'.repeat(64));
  const db = await openTestDatabase([
    ContainerWorkspace,
    WorkspaceRegistryRow,
    WorkspaceTemplate,
  ]);
  const containers = new FakeManagedContainers();
  const firewall = new FakeFirewall(containers.calls);
  const images = new FakeImages();
  const gibibyte = 1024 ** 3;
  const host = { memoryBytes: 64 * gibibyte, freeBytes: 32 * gibibyte };
  const freemem = vi
    .spyOn(os, 'freemem')
    .mockImplementation(() => host.freeBytes);
  syncBuiltinESMExports();
  const ledger = new OpenMachineLedger(features);
  const admission = new InstanceAdmissionService();
  const disk = new FakeHostDisk();
  const rows = new ContainerWorkspacesRepository(
    db.getRepository(ContainerWorkspace),
  );
  const gateways = new FakeEgressGateways();
  /** For most tests, which are not about templates. */
  const defaultTemplateId = randomUUID();
  const { image: _image, settings: plain, ...template } = templateRequest();
  await db.getRepository(WorkspaceTemplate).insert({
    ...template,
    ...settingsColumns(defaultTemplateId, plain),
    id: defaultTemplateId,
    imageId: 'browser',
    imageReference: null,
    hostIds: ['local'],
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  const quota = new WorkspaceQuotaService(config, ledger, rows);
  const engine = {
    hostCapacity: async () => {
      // The same silence as for the containers.
      if (containers.silent) await containers.list();
      const { memoryBytes } = host;
      return { memoryBytes, cpuCores: 16, dockerRootDir: null };
    },
  };
  const agents = new FakeWorkspaceAgents();
  const localEngine = {
    isInstalled: () => !missing.has('feature.docker'),
  } as LocalEnginePort;
  const stops: (() => void)[] = [];

  /** What one process holds in memory. A second one stands for Rebroid after a restart. */
  const startProcess = () => {
    const templateRows = new WorkspaceTemplatesRepository(
      db.getRepository(WorkspaceTemplate),
    );
    const registryRows = new WorkspaceRegistriesRepository(
      db.getRepository(WorkspaceRegistryRow),
    );
    const offered = new OfferedImages(registryRows);
    const status = new WorkspaceStatus();
    const runtime = new WorkspaceRuntimeService(
      config,
      containers,
      images as unknown as DockerImageRuntimePort,
      firewall as unknown as NetworkPolicyService,
      features,
      engine,
      disk,
    );
    const hosts = new WorkspaceHosts(
      config,
      features,
      runtime,
      localEngine,
      agents,
    );
    hosts.onApplicationBootstrap();
    stops.push(() => hosts.onModuleDestroy());
    const placement = new WorkspacePlacement(
      hosts,
      runtime,
      templateRows,
      rows,
      zones,
    );
    const views = new WorkspaceViews(
      config,
      rows,
      templateRows,
      offered,
      status,
      localEngine,
      hosts,
    );
    const changes = new WorkspaceChanges(rows, views);
    const rules = new WorkspaceTemplateRules(
      config,
      offered,
      quota,
      features,
      gateways,
    );
    const templates = new WorkspaceTemplatesService(
      config,
      offered,
      templateRows,
      rows,
      rules,
      placement,
      changes,
      features,
    );
    const workspaces = new ContainerWorkspacesService(
      config,
      rows,
      new WorkspaceStartPlans(templateRows, rules, placement, offered),
      quota,
      hosts,
      placement,
      status,
      views,
      changes,
      features,
      admission,
    );
    const watch = new WorkspaceWatchService(
      features,
      rows,
      workspaces,
      runtime,
      hosts,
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
      hosts,
    );
    const egressRoutes = new WorkspaceEgressRoutesService(
      rows,
      templateRows,
      runtime,
      firewall as unknown as NetworkPolicyService,
      status,
      changes,
      gateways,
    );
    const catalog = new WorkspaceCatalogService(
      config,
      offered,
      quota,
      placement,
      {
        installed: true,
      },
    );
    return {
      offered,
      registryRows,
      registries: new WorkspaceRegistriesService(registryRows, templateRows),
      templateRows,
      templates,
      status,
      views,
      changes,
      runtime,
      hosts,
      placement,
      workspaces,
      watch,
      shutdown,
      egressRoutes,
      catalog,
      /** Waits for the change the workspace is in, and answers whether it worked. */
      settled: async (id: string) => (await status.operation(id)?.done) ?? true,
    };
  };

  const first = startProcess();
  await first.templateRows.onModuleInit();

  /** Returns the id of a template that an administrator made. */
  const addTemplate = async (changes?: TemplateChanges) =>
    (await first.templates.create(admin, templateRequest(changes))).id;

  return {
    ...first,
    startProcess,
    defaultTemplateId,
    addTemplate,
    /** Asks for a workspace and answers it as the request does. */
    create: (
      caller: Caller = alice,
      dto: Partial<CreateContainerWorkspace> = {},
      maxOpenMachines?: number,
    ) =>
      first.workspaces.create(caller, maxOpenMachines, {
        templateId: defaultTemplateId,
        ...dto,
      }),
    /** A workspace from an earlier start, which is stopped and has nothing on the engine. */
    addStopped: async (
      caller: Caller = alice,
      changes: Partial<ContainerWorkspace> = {},
    ) => {
      const id = randomUUID();
      const image = findWorkspaceImage('browser')!;
      await rows.transaction(async (manager) => {
        const used = await rows.usedSubnets(manager, 'local');
        const { subnet, address } = workspaceNetworkOf(
          findFreeSubnet(workspaceSubnets, (free) => used.has(free))!,
        );
        await rows.insert(manager, {
          id,
          hostId: 'local',
          name: 'Work',
          color: null,
          ownerUserId: caller.userId,
          templateId: defaultTemplateId,
          imageId: image.id,
          imageReference: null,
          imageDigest: image.digest,
          selkiesVersion: image.selkiesVersion,
          desiredState: 'stopped',
          containerId: null,
          networkName: `rebroid-workspace-${id}`,
          subnet,
          address,
          homeVolume: `rebroid-workspace-home-${id}`,
          keepHome: true,
          cleanRun: false,
          ownIdleMinutes: null,
          memoryMb: 2_048,
          cpus: 1,
          idleMinutes: null,
          clipboard: true,
          uploads: true,
          downloads: true,
          allowInternet: true,
          allowCidrs: '[]',
          egressGatewayId: null,
          lastViewedAt: null,
          reservation: null,
          ...changes,
        });
      });
      return id;
    },
    /** A server whose agent is connected, and runs containers. */
    addAgent: (hostId: string, name?: string) => {
      enabled.add(AGENTS_FEATURE);
      return agents.add(hostId, name);
    },
    agents,
    /** A connected gateway, with the features that it needs. */
    addGateway: async (id: string) => {
      enabled.add('feature.egress-gateways');
      await db.query(
        `INSERT INTO egress_gateways (id, name, containerName, egressNetworkName, routeTableSlot)
         VALUES (?, ?, ?, 'egress', ?)`,
        [id, id, id, gateways.known.size + 1],
      );
      gateways.known.set(id, { id, name: id, state: 'connected' });
    },
    db,
    rows,
    gateways,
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
      for (const stop of stops) stop();
      freemem.mockRestore();
      syncBuiltinESMExports();
      setWorkflowKeyring(null);
      await db.destroy();
    },
  };
};

export type WorkspaceWorld = Awaited<ReturnType<typeof openWorkspaceWorld>>;
