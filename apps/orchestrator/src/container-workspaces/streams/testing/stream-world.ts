import { shortenDelays } from '../../../../../../test/shorten-timers';
import { vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import type { WorkspaceStreamAccess } from '@rebroid/core/contracts/container-workspace-streams';
import { MetricsService } from '../../../metrics/metrics.service';
import type { Caller } from '../../scope/caller';
import type { TemplateChanges } from '../../testing/template-request';
import { alice, openWorkspaceWorld } from '../../testing/workspace-world';
import {
  WorkspaceStreamAccessClient,
  workspaceAuthorizePath,
} from '../workspace-stream-access.client';
import { sandboxedOrigin } from '../workspace-stream-session';
import { WorkspaceScreens } from '../workspace-screens.service';
import { WorkspaceScreenHolds } from '../workspace-screen-holds';
import { WorkspaceStreamMetrics } from '../workspace-stream-metrics';
import { WorkspaceStreamTargets } from '../workspace-stream-targets';
import { WorkspaceStreamTokens } from '../workspace-stream-tokens';
import { WorkspaceStreamsService } from '../workspace-streams.service';
import { FakeSocket } from './fake-socket';
import { FakeStreamRelay } from './fake-stream-relay';

export const accountSessionId = '11111111-1111-4111-8111-111111111111';

/** What the web app says of an account. By default it confirms the one it is asked about, with every right. */
interface FakeWeb {
  overrides: Partial<WorkspaceStreamAccess>;
  /** Answers 403. */
  refuses: boolean;
  /** Answers 503, as while the web app restarts. */
  isDown: boolean;
  /** Answers wait for it. */
  hold: Promise<void>;
  /** The headers of each request. */
  requests: Headers[];
}

/** The real streams over the real workspaces, with a fake engine, relay and web app. */
export const openStreamWorld = async ({ idleMinutes = 60 } = {}) => {
  // Closing waits in steps for the sessions to end.
  shortenDelays();
  const workspaces = await openWorkspaceWorld({ idleMinutes });
  const web: FakeWeb = {
    overrides: {},
    refuses: false,
    isDown: false,
    hold: Promise.resolve(),
    requests: [],
  };
  const fetched = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (input, init) => {
      const url = String(input);
      if (url !== `http://web.test:3000${workspaceAuthorizePath}`)
        throw new Error(`Unexpected request to ${url}.`);
      const headers = new Headers(init?.headers);
      web.requests.push(headers);
      await web.hold;
      if (web.isDown) return new Response(null, { status: 503 });
      if (web.refuses) return new Response(null, { status: 403 });
      return Response.json({
        userId: headers.get('x-rebroid-workspace-user'),
        accountSessionId: headers.get('x-rebroid-workspace-account-session'),
        rights: { control: true },
        ...web.overrides,
      });
    });

  const config = new ConfigService({
    app: {
      sharedSecret: 'shared-secret',
      webInternalUrl: 'http://web.test:3000',
      containerWorkspaces: { idleMinutes },
    },
  });
  const metrics = new MetricsService();
  const streamMetrics = new WorkspaceStreamMetrics(metrics);
  const relay = new FakeStreamRelay();
  const targets = new WorkspaceStreamTargets(
    workspaces.workspaces,
    workspaces.rows,
    workspaces.status,
    workspaces.hosts,
  );
  const screens = new WorkspaceScreens(relay, workspaces.hosts);
  const tokens = new WorkspaceStreamTokens(screens, streamMetrics);
  const holds = new WorkspaceScreenHolds(
    screens,
    tokens,
    workspaces.workspaces,
    workspaces.changes,
    workspaces.status,
  );
  holds.onModuleInit();
  const streams = new WorkspaceStreamsService(
    config,
    workspaces.features,
    workspaces.workspaces,
    workspaces.changes,
    targets,
    new WorkspaceStreamAccessClient(config),
    tokens,
    holds,
    streamMetrics,
    screens,
  );
  streams.onModuleInit();

  /** Lets answers, writes and events settle. */
  const flush = async (turns = 30) => {
    for (let turn = 0; turn < turns; turn += 1)
      await new Promise((resolve) => setImmediate(resolve));
  };

  /** A running workspace of the caller. */
  const start = async (caller: Caller = alice, template?: TemplateChanges) => {
    const { id } = await workspaces.create(
      caller,
      template && { templateId: await workspaces.addTemplate(template) },
    );
    if (!(await workspaces.settled(id)))
      throw new Error('The workspace did not start.');
    await flush();
    return id;
  };

  /** Makes the container of a running workspace one of a release before the home folder was served. */
  const serveDownloadsOnly = (id: string) => {
    const { container } = workspaces.containers.of(id);
    container!.spec.env = container!.spec.env.map((entry) =>
      entry.replace(/^(SELKIES_FILE_MANAGER_PATH)=.*/, '$1=/config/Downloads'),
    );
  };

  const mint = (
    id: string,
    {
      caller = alice,
      control = true,
    }: { caller?: Caller; control?: boolean } = {},
  ) =>
    streams.mint(caller, id, {
      accountSessionId,
      rights: { control },
    });

  /** Connects a browser with a ticket, as the page of the screen does. */
  const connect = (
    id: string,
    ticket: string | null,
    origin: string | undefined = sandboxedOrigin,
  ) => {
    const browser = new FakeSocket();
    const served = streams.serve(
      browser.webSocket,
      { ticket, workspaceId: id },
      origin,
    );
    return { browser, served };
  };

  /** Takes a ticket and opens its stream. */
  const open = async (id: string, options?: Parameters<typeof mint>[1]) => {
    const { ticket } = await mint(id, options);
    /** Why it ended, once it did. */
    const end: { reason?: string } = {};
    streams.onEnd({ ticket, workspaceId: id }, (reason) => {
      end.reason = reason;
    });
    const before = relay.streams.length;
    const { browser, served } = connect(id, ticket);
    await flush();
    const stream = relay.streams[before];
    if (!stream) throw new Error(`The stream did not open: ${end.reason}.`);
    return {
      ticket,
      browser,
      served,
      end,
      ...stream,
      workspace: stream.socket,
    };
  };

  /** The value of a counter or gauge: the sum of its series with these labels. */
  const metric = async (name: string, labels: Record<string, string> = {}) => {
    const found = (await metrics.registry.getMetricsAsJSON()).find(
      (candidate) => candidate.name === name,
    );
    return (found?.values ?? [])
      .filter((value) =>
        Object.entries(labels).every(
          ([key, expected]) => value.labels[key] === expected,
        ),
      )
      .reduce((sum, { value }) => sum + value, 0);
  };

  return {
    targets,
    screens,
    holds,
    workspaces,
    streams,
    relay,
    web,
    flush,
    start,
    serveDownloadsOnly,
    mint,
    connect,
    open,
    metric,
    close: async () => {
      await streams.beforeApplicationShutdown();
      streams.onModuleDestroy();
      holds.onModuleDestroy();
      fetched.mockRestore();
      await workspaces.close();
    },
  };
};

export type StreamWorld = Awaited<ReturnType<typeof openStreamWorld>>;
