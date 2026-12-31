import { shortenDelays } from '../../../../../test/shorten-timers';
import { vi } from 'vitest';
import websocket from '@fastify/websocket';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import type { Socket } from 'node:net';
import { type Duplex, PassThrough } from 'node:stream';
import { HttpValidationPipe } from '../../common/http-validation.pipe';
import { browserCredentials } from '../../browser-access/browser-credentials';
import { websocketMaxPayload } from '../../common/websocket-frame-limit';
import { registerSessionWebSocket } from '../../console-sessions/session-websocket';
import { FeatureFlagsGuard } from '../../feature-flags/feature-flags.guard';
import {
  FeatureDisabledException,
  FeatureFlagsService,
} from '../../feature-flags/feature-flags.service';
import {
  LIBVIRT_CONSOLE,
  LIBVIRT_INVENTORY_EVENTS,
  LIBVIRT_MACHINE_INSIGHTS,
} from '@rebroid/libvirt-adapter/contracts';
import { LIBVIRT_HOSTS } from '../../libvirt/contracts/libvirt-hosts.port';
import type { InMemoryLibvirt } from '@rebroid/libvirt-adapter/testing';
import { MetricsService } from '../../metrics/metrics.service';
import {
  SAVED_SIGN_INS,
  type OpenedSignIn,
  type SavedSignInsPort,
  type SignInConnection,
  signInEndpointOf,
} from '../../saved-sign-ins/contracts/saved-sign-ins.port';
import {
  STREAM_RELAY,
  StreamRelayError,
  type StreamRelayPort,
} from '../../stream-relay/contracts/stream-relay.port';
import { ActivityOutboxSender } from '../activity/activity-outbox.sender';
import type { ActivityReport } from '../activity/activity-rules';
import { MachineActivityRecorder } from '../activity/machine-activity.recorder';
import {
  ConsoleAuthorizationClient,
  consoleAuthorizePath,
  type ConsoleIdentity,
} from '../console/sessions/console-authorization.client';
import { ConsoleAutomationService } from '../console/automation/console-automation.service';
import { ConsoleAutomationState } from '../console/automation/console-automation-state';
import type { ConsoleAutomationTimings } from '../console/automation/console-automation-timings';
import { ConsoleMetrics } from '../console/sessions/console-metrics';
import { MachineConnectionsService } from '../console/connections/machine-connections.service';
import { RdpAccessService } from '../console/rdp/rdp-access.service';
import { consoleSessionsPath } from '../console/sessions/console-session';
import { ConsoleSessionService } from '../console/sessions/console-session.service';
import { MachineConnectionFilesController } from '../controllers/machine-connection-files.controller';
import { MachineConnectionsController } from '../controllers/machine-connections.controller';
import { VmConsoleRdpController } from '../controllers/vm-console-rdp.controller';
import { VmConsoleRevocationController } from '../controllers/vm-console-revocation.controller';
import { VmConsoleSessionsController } from '../controllers/vm-console-sessions.controller';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import { MachineMetadataService } from '../metadata/machine-metadata.service';
import { ConsoleViewer } from './console-viewer';
import { makeConsoleReady, useFakeRfbServers } from './fake-rfb-consoles';
import { lifecycleMachines, openLifecycleWorld } from './lifecycle-world';
import {
  type FeatureFlagKey,
  VIRTUAL_MACHINES_FEATURE,
} from '../../feature-flags/feature-flag.registry';
import { inMemoryHostsPort } from '../../libvirt/testing/in-memory-hosts';

/** The machines the console specs use: `lifecycleMachines`, plus a paused transient one nobody owns. */
export const consoleMachines = {
  /** Running on host a, alice's. */
  web: lifecycleMachines.web,
  /** Shut off on host a, alice's. */
  db: lifecycleMachines.db,
  /** Paused and transient on host a, nobody's. */
  scratch: { hostId: 'a', uuid: 'a0000000-0000-4000-8000-000000000003' },
  /** Running on host b, bob's. */
  ci: lifecycleMachines.ci,
} as const;

const consoleHost = 'rebroid.test';
const secret = 'shared-secret';

/** The headers of a browser's upgrade request through the edge. */
export const browserHeaders = {
  host: consoleHost,
  origin: `https://${consoleHost}`,
  cookie: 'next-auth.session-token=abc',
};

export const consoleCallers = {
  admin: { 'x-rebroid-vm-user': 'admin', 'x-rebroid-vm-scope': 'all' },
  alice: { 'x-rebroid-vm-user': 'alice', 'x-rebroid-vm-scope': 'owner' },
  bob: { 'x-rebroid-vm-user': 'bob', 'x-rebroid-vm-scope': 'owner' },
} as const;

/**
 * What the web app's authorize route is doing for the console specs. By
 * default it vouches for the session's own user, with a stable account
 * session and every capability.
 */
interface FakeWebConsole {
  /** Replaces fields of the answer, for every user: another account, session or capabilities. */
  overrides: Partial<ConsoleIdentity>;
  /** Answer 403. */
  refuse: boolean;
  /** Answer 503, as while the web app restarts. */
  down: boolean;
  /** When set, answers wait for it: a browser stays in admission until it settles. */
  hold: Promise<void> | null;
  calls: {
    cookie: string | null;
    secret: string | null;
    forwardedHost: string | null;
    user: string | null;
    host: string | null;
    machine: string | null;
  }[];
}

interface ConsoleSettingsForTests {
  maxPerMachine: number;
  maxPerUser: number;
  maxSessions: number;
  idleMinutes: number | null;
  maxHours: number | null;
  maxAutomation: number;
  keyPacingMs: number;
  /** Short waits for the automation console, so specs do not sit through production ones. */
  timings: Partial<ConsoleAutomationTimings>;
}

/** A minted session as the mint answers. */
export interface MintedSession {
  sessionId: string;
  protocol: 'vnc' | 'rdp';
  path: string;
  expiresAt: string;
  capabilities: { control: boolean; clipboard: boolean };
  clipboard: string;
  pointer: string;
  resizable: string;
}

/**
 * The Nest app of the console specs (Seam 1): the real read model, console
 * session service and controller over `InMemoryLibvirt`, a fake RFB server
 * behind every `openVnc`, a fake web authorize route (as `fetch`), and the
 * real activity recorder writing to an in-memory outbox. The browser side is
 * `fastify.injectWS`.
 *
 * `fake` holds the local hosts `a` and `b` with `seedHosts(['a', 'b'])` (a
 * spec builds it: only specs may import the fake). Machines are the lifecycle world's (see `consoleMachines`); the running ones
 * have a console that is ready. Call `close` when done.
 */
export const openConsoleWorld = async (fake: InMemoryLibvirt) => {
  const world = await openLifecycleWorld(fake);
  /** The one port object the service uses, so specs can spy on it. */
  const consolePort = fake.consolePort;
  const rfb = useFakeRfbServers(fake);
  for (const ref of [
    consoleMachines.web,
    consoleMachines.scratch,
    consoleMachines.ci,
  ]) {
    makeConsoleReady(fake, ref);
  }

  const featureListeners = new Set<() => void>();
  const features = {
    enabled: true,
    remoteDesktops: true,
    isEnabled: (key: FeatureFlagKey = VIRTUAL_MACHINES_FEATURE) =>
      features.enabled &&
      (key !== 'feature.remote-desktops' || features.remoteDesktops),
    assertEnabled: (key: FeatureFlagKey = VIRTUAL_MACHINES_FEATURE) => {
      if (!features.isEnabled(key)) throw new FeatureDisabledException(key);
    },
    subscribe: (listener: () => void) => {
      featureListeners.add(listener);
      return () => featureListeners.delete(listener);
    },
    /** Turns the feature off the way the settings do. */
    turnOff: () => {
      features.enabled = false;
      for (const listener of [...featureListeners]) listener();
    },
    turnOffRemoteDesktops: () => {
      features.remoteDesktops = false;
      for (const listener of [...featureListeners]) listener();
    },
  };

  const settings: ConsoleSettingsForTests = {
    maxPerMachine: 4,
    maxPerUser: 4,
    maxSessions: 64,
    idleMinutes: null,
    maxHours: null,
    maxAutomation: 32,
    keyPacingMs: 0,
    timings: {
      frameIntervalMs: 0,
      inputLandMs: 100,
      settleQuietMs: 20,
      settleTimeoutMs: 200,
      clipboardReadMs: 150,
      clipboardWriteMs: 150,
      resizeMs: 300,
      pointerMs: 150,
      restoreMs: 300,
    },
  };
  const config = new ConfigService({
    app: {
      sharedSecret: secret,
      webInternalUrl: 'http://web.test:3000',
      virtualMachines: { console: settings },
    },
  });

  const web: FakeWebConsole = {
    overrides: {},
    refuse: false,
    down: false,
    hold: null,
    calls: [],
  };
  const accountSessions = new Map<string, string>();
  const fetchSpy = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation((input, init) => {
      const url = new URL(String(input));
      if (url.pathname !== consoleAuthorizePath) {
        return Promise.reject(new Error(`Unexpected request ${url.href}`));
      }
      const headers = new Headers(init?.headers);
      web.calls.push({
        cookie: headers.get('cookie'),
        secret: headers.get('x-orchestrator-secret'),
        forwardedHost: headers.get('x-forwarded-host'),
        user: headers.get('x-rebroid-vm-console-user'),
        host: headers.get('x-rebroid-vm-console-host'),
        machine: headers.get('x-rebroid-vm-console-machine'),
      });
      const user = headers.get('x-rebroid-vm-console-user') ?? '';
      if (!accountSessions.has(user)) accountSessions.set(user, randomUUID());
      const identity: ConsoleIdentity = {
        userId: user,
        accountSessionId: accountSessions.get(user) ?? '',
        capabilities: { control: true, clipboard: true },
        ...web.overrides,
      };
      const answer = () => {
        if (web.down) return new Response(null, { status: 503 });
        if (web.refuse) return new Response(null, { status: 403 });
        return Response.json(identity);
      };
      return web.hold ? web.hold.then(answer) : Promise.resolve(answer());
    });

  /** Whether this deployment reaches the guests of its own host and typed addresses, and what is there. */
  const relay: {
    installed: boolean;
    openRemote: StreamRelayPort['openRemote'];
  } = {
    installed: true,
    openRemote: (): Promise<Duplex> =>
      Promise.reject(new StreamRelayError('target_unreachable')),
  };

  /** Which sign-in an account uses on a connection, by both ids, with what it was chosen for, and what is in each. */
  const usedSignIns = new Map<string, { signInId: string; endpoint: string }>();
  const openedSignIns = new Map<string, OpenedSignIn>();
  const usedSignInOf = (userId: string, connection: SignInConnection) => {
    const used = usedSignIns.get(`${userId}/${connection.id}`);
    return used?.endpoint === signInEndpointOf(connection)
      ? used.signInId
      : null;
  };
  const signIns: SavedSignInsPort = {
    usedAt: (userId, connections) =>
      Promise.resolve(
        new Map(
          connections.flatMap((connection) => {
            const signInId = usedSignInOf(userId, connection);
            return signInId ? [[connection.id, signInId] as const] : [];
          }),
        ),
      ),
    assertOwned: () => Promise.resolve(),
    use: (userId, connection, signInId) => {
      const key = `${userId}/${connection.id}`;
      const endpoint = signInEndpointOf(connection);
      if (signInId) usedSignIns.set(key, { signInId, endpoint });
      else usedSignIns.delete(key);
      return Promise.resolve();
    },
    open: (userId, connection) =>
      Promise.resolve(
        openedSignIns.get(usedSignInOf(userId, connection) ?? '') ?? null,
      ),
    forget: (ids: readonly string[]) => {
      for (const key of usedSignIns.keys())
        if (ids.some((id) => key.endsWith(`/${id}`))) usedSignIns.delete(key);
      return Promise.resolve();
    },
    removeOwners: () => Promise.resolve(),
  };

  const metrics = new MetricsService();
  const sender = { wake: () => undefined } as unknown as ActivityOutboxSender;
  const recorder = new MachineActivityRecorder(
    world.database.outbox,
    sender,
    world.model,
    fake.inventoryPort,
    fake.eventsPort,
    features as unknown as FeatureFlagsService,
  );
  recorder.onModuleInit();

  const module = await Test.createTestingModule({
    controllers: [
      VmConsoleSessionsController,
      VmConsoleRdpController,
      MachineConnectionFilesController,
      MachineConnectionsController,
      VmConsoleRevocationController,
    ],
    providers: [
      ConsoleSessionService,
      RdpAccessService,
      MachineConnectionsService,
      ConsoleAuthorizationClient,
      ConsoleMetrics,
      { provide: MetricsService, useValue: metrics },
      { provide: ConfigService, useValue: config },
      { provide: InventoryReadModel, useValue: world.model },
      { provide: LIBVIRT_CONSOLE, useValue: consolePort },
      { provide: LIBVIRT_INVENTORY_EVENTS, useValue: fake.eventsPort },
      { provide: LIBVIRT_MACHINE_INSIGHTS, useValue: fake.insightsPort },
      { provide: STREAM_RELAY, useValue: relay },
      { provide: SAVED_SIGN_INS, useValue: signIns },
      { provide: LIBVIRT_HOSTS, useValue: inMemoryHostsPort(fake) },
      { provide: FeatureFlagsService, useValue: features },
      { provide: MachineActivityRecorder, useValue: recorder },
      { provide: MachineMetadataService, useValue: world.metadata },
      ConsoleAutomationState,
      ConsoleAutomationService,
    ],
  }).compile();
  const app = module.createNestApplication<NestFastifyApplication>(
    new FastifyAdapter(),
  );
  app.useGlobalGuards(
    new FeatureFlagsGuard(
      new Reflector(),
      features as unknown as FeatureFlagsService,
    ),
  );
  app.useGlobalPipes(new HttpValidationPipe());
  const fastify = app.getHttpAdapter().getInstance();
  await fastify.register(websocket, {
    options: { maxPayload: websocketMaxPayload },
  });
  const service = module.get(ConsoleSessionService);
  const automation = module.get(ConsoleAutomationService);
  const automationState = module.get(ConsoleAutomationState);
  registerSessionWebSocket(
    fastify,
    consoleSessionsPath,
    browserCredentials,
    service,
  );
  await app.init();
  await fastify.ready();

  const machineUrl = ({ hostId, uuid }: { hostId: string; uuid: string }) =>
    `/virtual-machines/hosts/${hostId}/machines/${uuid}`;

  /** Lets events, writes and the read model settle. */
  const flush = async (turns = 8) => {
    for (let turn = 0; turn < turns; turn += 1) {
      await new Promise((resolve) => setImmediate(resolve));
    }
  };

  const mint = (
    ref: { hostId: string; uuid: string },
    caller: Record<string, string> = consoleCallers.alice,
    capabilities: { control: boolean; clipboard: boolean } = {
      control: false,
      clipboard: false,
    },
  ) =>
    app.inject({
      method: 'POST',
      url: `${machineUrl(ref)}/console/sessions`,
      headers: caller,
      payload: { capabilities },
    });

  /** Asks for an RDP session, with both rights it needs unless `changes` says otherwise. */
  const mintRdp = (
    ref: { hostId: string; uuid: string } = consoleMachines.web,
    caller: Record<string, string> = consoleCallers.alice,
    changes: object = {},
  ) =>
    app.inject({
      method: 'POST',
      url: `${machineUrl(ref)}/console/sessions`,
      headers: caller,
      payload: {
        protocol: 'rdp',
        capabilities: { control: true, clipboard: true },
        ...changes,
      },
    });

  /** Mints a session that must succeed. */
  const mintOk = async (
    ref: { hostId: string; uuid: string } = consoleMachines.web,
    caller: Record<string, string> = consoleCallers.alice,
    capabilities?: { control: boolean; clipboard: boolean },
  ): Promise<MintedSession> => {
    const response = await mint(ref, caller, capabilities);
    if (response.statusCode !== 201) {
      throw new Error(`Mint answered ${response.statusCode}: ${response.body}`);
    }
    return response.json<MintedSession>();
  };

  /** Opens the browser WebSocket of a session, as the edge hands it over. `connection` is the browser's TCP connection. */
  const connect = async (
    id: string,
    headers: Record<string, string> = browserHeaders,
    connection = new PassThrough(),
  ) => {
    let viewer: ConsoleViewer | undefined;
    await fastify.injectWS(
      `/console/vm/sessions/${id}`,
      { headers, socket: connection as unknown as Socket },
      {
        onInit: (socket) => {
          viewer = new ConsoleViewer(socket);
        },
      },
    );
    if (!viewer) throw new Error('The upgrade did not create a viewer.');
    return viewer;
  };

  /** Mints and opens a console, and runs the viewer's handshake. */
  const openConsole = async (
    ref: { hostId: string; uuid: string } = consoleMachines.web,
    caller: Record<string, string> = consoleCallers.alice,
    capabilities?: { control: boolean; clipboard: boolean },
  ) => {
    const session = await mintOk(ref, caller, capabilities);
    const viewer = await connect(session.sessionId);
    const serverInit = await viewer.handshake();
    return { session, viewer, serverInit };
  };

  /** What the activity outbox holds, oldest first. */
  const activity = async (): Promise<ActivityReport[]> =>
    (await world.database.outbox.oldest(100)).map(
      (row) => JSON.parse(row.payload) as ActivityReport,
    );

  /** The current value of a counter or gauge: the sum of its series with these labels (0 when it has none yet). */
  const metric = async (
    name: string,
    labels: Record<string, string> = {},
  ): Promise<number> => {
    const found = (await metrics.registry.getMetricsAsJSON()).find(
      (candidate) => candidate.name === name,
    );
    return (found?.values ?? [])
      .filter((candidate) =>
        Object.entries(labels).every(
          ([key, expected]) => candidate.labels[key] === expected,
        ),
      )
      .reduce((sum, { value }) => sum + value, 0);
  };

  return {
    fake,
    consolePort,
    world,
    rfb,
    relay,
    openedSignIns,
    features,
    settings,
    web,
    service,
    automation,
    automationState,
    app,
    fastify,
    flush,
    machineUrl,
    mint,
    mintRdp,
    mintOk,
    connect,
    openConsole,
    activity,
    metric,
    close: async () => {
      // It waits in steps for the sessions to end.
      shortenDelays();
      rfb.closeAll();
      await app.close();
      recorder.onModuleDestroy();
      await world.close();
      fetchSpy.mockRestore();
    },
  };
};

export type ConsoleWorld = Awaited<ReturnType<typeof openConsoleWorld>>;
