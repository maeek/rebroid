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
import { getRepositoryToken } from '@nestjs/typeorm';
import type { AgentSession, AgentStatus } from '@rebroid/agent-protocol';
import type {
  CreateRemoteDesktop,
  RemoteDesktop as RemoteDesktopView,
  RemoteDesktopAccess,
  RemoteDesktopSession,
} from '@rebroid/core/contracts/remote-desktops';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';
import { WebSocket } from 'ws';
import { browserCredentials } from '../../browser-access/browser-credentials';
import { HttpValidationPipe } from '../../common/http-validation.pipe';
import { websocketMaxPayload } from '../../common/websocket-frame-limit';
import { registerSessionWebSocket } from '../../console-sessions/session-websocket';
import { FeatureFlagsGuard } from '../../feature-flags/feature-flags.guard';
import {
  FeatureDisabledException,
  FeatureFlagsService,
} from '../../feature-flags/feature-flags.service';
import {
  type AgentHostRecord,
  HOST_AGENTS,
} from '../../host-agents/contracts/host-agents.port';
import { MetricsService } from '../../metrics/metrics.service';
import { SAVED_SIGN_INS } from '../../saved-sign-ins/contracts/saved-sign-ins.port';
import {
  SavedSignIn,
  SavedSignInUse,
} from '../../saved-sign-ins/persistence/saved-sign-in.entity';
import { SavedSignInsRepository } from '../../saved-sign-ins/persistence/saved-sign-ins.repository';
import { SavedSignInsService } from '../../saved-sign-ins/saved-sign-ins.service';
import {
  STREAM_RELAY,
  StreamRelayError,
  type StreamRelayErrorCode,
} from '../../stream-relay/contracts/stream-relay.port';
import { ZONES } from '../../zones/contracts/zones.port';
import { openZones } from '../../zones/testing/open-zones';
import { RemoteDesktopAccountsController } from '../controllers/remote-desktop-accounts.controller';
import { RemoteDesktopFilesController } from '../controllers/remote-desktop-files.controller';
import { RemoteDesktopsController } from '../controllers/remote-desktops.controller';
import { RemoteDesktopIdentities } from '../desktops/remote-desktop-identities';
import { RemoteDesktopsService } from '../desktops/remote-desktops.service';
import { RemoteHostsService } from '../hosts/remote-hosts.service';
import { RemoteDesktop } from '../persistence/remote-desktop.entity';
import { RemoteDesktopsRepository } from '../persistence/remote-desktops.repository';
import { RemoteDesktopFeatureShutdownService } from '../platform/remote-desktop-feature-shutdown.service';
import { REMOTE_DESKTOPS_FEATURE } from '../remote-desktops-feature';
import {
  RemoteDesktopAccessClient,
  remoteDesktopAuthorizePath,
} from '../sessions/remote-desktop-access.client';
import { RemoteDesktopMetrics } from '../sessions/remote-desktop-metrics';
import { remoteDesktopSessionsPath } from '../sessions/remote-desktop-session';
import { RemoteDesktopSessionsService } from '../sessions/remote-desktop-sessions.service';
import { openTestDatabase } from '../../database/testing/open-test-database';

const publicHost = 'rebroid.test';

/** The headers of a browser's upgrade request through the edge. */
export const browserHeaders = {
  host: publicHost,
  origin: `https://${publicHost}`,
  cookie: '__Host-rebroid-session=abc',
};

const callerOf = (userId: string, scope: 'all' | 'owner') => ({
  'x-rebroid-remote-desktop-caller': userId,
  'x-rebroid-remote-desktop-scope': scope,
});
export const callers = {
  admin: callerOf('admin', 'all'),
  alice: callerOf('alice', 'owner'),
  bob: callerOf('bob', 'owner'),
};
type CallerHeaders = Record<string, string>;

/** The sign-in of the only browser in these specs. */
const accountSessionId = '11111111-1111-4111-8111-111111111111';

export const until = async (isDone: () => boolean | Promise<boolean>) => {
  const deadline = performance.now() + 4_000;
  while (!(await isDone())) {
    if (performance.now() > deadline) throw new Error('It did not happen.');
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
};

/** What a browser gets on a session's WebSocket. */
class RemoteViewer {
  readonly messages: Record<string, unknown>[] = [];
  output = Buffer.alloc(0);
  readonly closed: Promise<{ code: number; reason: string }>;

  constructor(readonly socket: WebSocket) {
    socket.on('error', () => undefined);
    socket.on('message', (data: Buffer, isBinary: boolean) => {
      if (isBinary) this.output = Buffer.concat([this.output, data]);
      else
        this.messages.push(
          JSON.parse(data.toString()) as Record<string, unknown>,
        );
    });
    this.closed = new Promise((resolve) => {
      socket.once('close', (code, reason) =>
        resolve({ code, reason: reason.toString() }),
      );
    });
  }

  say(message: object) {
    this.socket.send(JSON.stringify(message));
  }

  async hears(type: string) {
    await until(() => this.messages.some((message) => message.type === type));
  }

  /** Signs in when the server asks for it. */
  async signIn(password = 'secret', username = 'ada') {
    await this.hears('sign-in-needed');
    this.say({ type: 'sign-in', username, password });
  }
}

/** The computers behind the relay, by `host:port`: what answers there, or why nothing does. */
class FakeRelay {
  installed = true;
  readonly computers = new Map<
    string,
    (() => Duplex) | StreamRelayErrorCode | StreamRelayError
  >();
  /** Every address it was asked for. */
  readonly dialled: string[] = [];
  /** The protocol it was told each time, which decides about Rebroid's own server. */
  readonly protocols: (string | undefined)[] = [];

  async openRemote(
    host: string,
    port: number,
    _signal?: AbortSignal,
    protocol?: string,
  ): Promise<Duplex> {
    const address = `${host}:${port}`;
    this.dialled.push(address);
    this.protocols.push(protocol);
    const computer = this.computers.get(address) ?? 'target_unreachable';
    if (typeof computer === 'string') throw new StreamRelayError(computer);
    if (computer instanceof StreamRelayError) throw computer;
    return computer();
  }
}

/** The agents of two other servers. Remote desktops may connect through the first. */
export const agentIds = {
  lab: '6b3f0d2a-4c1e-4f7a-9a51-0c2d7e1f8a01',
  closed: '6b3f0d2a-4c1e-4f7a-9a51-0c2d7e1f8a02',
};

class FakeAgents {
  private records = [
    { id: agentIds.lab, name: 'Lab', remoteDesktops: true },
    { id: agentIds.closed, name: 'Closed', remoteDesktops: false },
  ].map((host): AgentHostRecord => ({
    ...host,
    enabled: true,
    docker: true,
    services: null,
  }));
  private readonly followers = new Map<string, (status: AgentStatus) => void>();
  private readonly listeners = new Set<() => void>();
  /** The services of the agents that connect from now on. */
  services = ['remote'];
  /** Opens a stream on the agent, or fails as it does. */
  readonly open = vi.fn<AgentSession['openDuplex']>();

  hosts = () => this.records;
  localHostName = () => null;

  subscribeHosts = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  consumer = () => ({
    accept: (hostId: string, listener: (status: AgentStatus) => void) => {
      this.followers.set(hostId, listener);
      this.say(hostId, { status: 'connecting' });
      return () => this.followers.delete(hostId);
    },
  });

  private say(hostId: string, status: AgentStatus) {
    this.followers.get(hostId)?.(status);
  }

  connect(hostId: string) {
    const session = {
      services: this.services,
      openDuplex: this.open,
    } as Partial<AgentSession> as AgentSession;
    this.say(hostId, { status: 'connected', session, duplicate: null });
  }

  disconnect(hostId: string) {
    this.say(hostId, { status: 'disconnected' });
  }

  /** As an administrator does on the page of the agent. */
  allow(hostId: string, remoteDesktops: boolean) {
    this.records = this.records.map((host) =>
      host.id === hostId ? { ...host, remoteDesktops } : host,
    );
    for (const listener of this.listeners) listener();
  }
}

/**
 * The module as the API and a browser see it: real controllers, services and
 * database, with the relay and web's authorize route (as `fetch`) made up.
 */
export const openRemoteDesktopWorld = async (zones = openZones()) => {
  // Closing waits in steps for the sessions to end.
  shortenDelays();
  const db = await openTestDatabase([
    RemoteDesktop,
    SavedSignIn,
    SavedSignInUse,
  ]);
  const listeners = new Set<() => void>();
  const features = {
    enabled: true,
    isEnabled: () => features.enabled,
    assertEnabled: () => {
      if (!features.enabled)
        throw new FeatureDisabledException(REMOTE_DESKTOPS_FEATURE);
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    registerShutdownHandler: vi.fn(() => () => undefined),
    turnOff: () => {
      features.enabled = false;
      for (const listener of listeners) listener();
    },
  };
  const relay = new FakeRelay();
  const agents = new FakeAgents();
  const web = {
    /** Replaces fields of the answer, which grants by default. */
    access: {} as Partial<RemoteDesktopAccess>,
    /** Answers with this status instead. */
    status: 200,
    /** The headers of each question. */
    questions: [] as Headers[],
  };
  const fetched = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (input, init) => {
      const { pathname } = new URL(String(input));
      if (pathname !== remoteDesktopAuthorizePath)
        throw new Error(`Unexpected request to ${pathname}.`);
      const headers = new Headers(init?.headers);
      web.questions.push(headers);
      if (web.status !== 200) return new Response(null, { status: web.status });
      const userId = headers.get('x-rebroid-remote-desktop-user') ?? '';
      return Response.json({
        userId,
        accountSessionId,
        open: true,
        scope: userId === 'admin' ? 'all' : 'owner',
        ...web.access,
      } satisfies RemoteDesktopAccess);
    });

  const metrics = new MetricsService();
  const module = await Test.createTestingModule({
    controllers: [
      RemoteDesktopFilesController,
      RemoteDesktopsController,
      RemoteDesktopAccountsController,
    ],
    providers: [
      RemoteDesktopsRepository,
      RemoteDesktopIdentities,
      RemoteHostsService,
      RemoteDesktopsService,
      RemoteDesktopAccessClient,
      RemoteDesktopMetrics,
      RemoteDesktopSessionsService,
      RemoteDesktopFeatureShutdownService,
      {
        provide: getRepositoryToken(RemoteDesktop),
        useValue: db.getRepository(RemoteDesktop),
      },
      SavedSignInsRepository,
      SavedSignInsService,
      { provide: SAVED_SIGN_INS, useExisting: SavedSignInsService },
      ...[SavedSignIn, SavedSignInUse].map((entity) => ({
        provide: getRepositoryToken(entity),
        useValue: db.getRepository<SavedSignIn | SavedSignInUse>(entity),
      })),
      { provide: MetricsService, useValue: metrics },
      { provide: STREAM_RELAY, useValue: relay },
      { provide: HOST_AGENTS, useValue: agents },
      { provide: ZONES, useValue: zones },
      { provide: FeatureFlagsService, useValue: features },
      {
        provide: ConfigService,
        useValue: new ConfigService({
          app: {
            sharedSecret: 'shared-secret',
            webInternalUrl: 'http://web.test:3000',
          },
        }),
      },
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
  const sessions = module.get(RemoteDesktopSessionsService);
  registerSessionWebSocket(
    fastify,
    remoteDesktopSessionsPath,
    browserCredentials,
    sessions,
  );
  await app.listen(0, '127.0.0.1');
  const { port } = app.getHttpServer().address() as AddressInfo;

  const ask = (
    method: 'DELETE' | 'GET' | 'POST' | 'PUT',
    path: string,
    payload?: object,
    caller: CallerHeaders = callers.alice,
  ) =>
    app.inject({
      method,
      url: `/remote-desktops${path}`,
      headers: caller,
      payload,
    });

  const save = async (
    changes: Partial<CreateRemoteDesktop> = {},
    caller: CallerHeaders = callers.alice,
  ) => {
    const response = await ask(
      'POST',
      '',
      {
        name: 'Server',
        protocol: 'ssh',
        host: 'pc.test',
        port: 22,
        ...changes,
      },
      caller,
    );
    if (response.statusCode !== 201) throw new Error(response.body);
    return response.json<RemoteDesktopView>();
  };

  const mint = (
    id: string,
    caller: CallerHeaders = callers.alice,
    askSignIn = false,
  ) => ask('POST', `/${id}/sessions`, { accountSessionId, askSignIn }, caller);

  /** Opens the WebSocket of a session, as the edge hands it over. */
  const connect = async (
    sessionId: string,
    headers: Record<string, string> = browserHeaders,
  ) =>
    new RemoteViewer(
      new WebSocket(
        `ws://127.0.0.1:${port}/console/remote/sessions/${sessionId}`,
        { headers },
      ),
    );

  const open = async (id: string, caller: CallerHeaders = callers.alice) => {
    const response = await mint(id, caller);
    if (response.statusCode !== 201) throw new Error(response.body);
    return connect(response.json<RemoteDesktopSession>().sessionId);
  };

  /** The sum of the series of a metric with these labels. */
  const metric = async (name: string, labels: Record<string, string> = {}) => {
    const found = (await metrics.registry.getMetricsAsJSON()).find(
      (candidate) => candidate.name === name,
    );
    return (found?.values ?? [])
      .filter((series) =>
        Object.entries(labels).every(
          ([key, value]) => series.labels[key] === value,
        ),
      )
      .reduce((sum, { value }) => sum + value, 0);
  };

  return {
    ask,
    save,
    mint,
    connect,
    open,
    metric,
    features,
    relay,
    agents,
    web,
    sessions,
    signIns: module.get(SavedSignInsService),
    shutdown: module.get(RemoteDesktopFeatureShutdownService),
    /** One entry as the API shows it. */
    read: async (id: string, caller: CallerHeaders = callers.admin) =>
      (await ask('GET', `/${id}`, undefined, caller)).json<RemoteDesktopView>(),
    close: async () => {
      await app.close();
      await db.destroy();
      fetched.mockRestore();
    },
  };
};

export type RemoteDesktopWorld = Awaited<
  ReturnType<typeof openRemoteDesktopWorld>
>;
