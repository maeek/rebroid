import { Test } from '@nestjs/testing';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AppModule } from './app.module';
import { DataSource } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { AndroidApplication } from './android-apps/android-application.entity';
import { AutomationRunEventsRepository } from './automations/persistence/automation-run-events.repository';
import { AutomationRunsRepository } from './automations/persistence/automation-runs.repository';
import { orchestratorMigrations } from './database/migrations';
import { knownOrchestratorMigrationNames } from './database/migrations';
import { FeatureFlagsService } from './feature-flags/feature-flags.service';
import {
  configureFastifyPlatform,
  createFastifyAdapter,
} from './platform/http-platform';
import { registerRawRoutes } from './raw-routes/register-raw-routes';
import { setWorkflowKeyring } from './database/workflow-keyring';
import { AiProviderSettingsService } from './settings/ai-provider-settings.service';
import type { ScheduledTask } from '@rebroid/core/contracts/scheduled-tasks';

const envKeys = [
  'BACKUPS_DIR',
  'DATABASE_PATH',
  'DISPLAY_SIDECAR_AUTO_START',
  'DISPLAY_SIDECAR_INTERNAL_BASE_URL',
  'DOCKER_HOST',
  'DOCKER_SOCKET_PATH',
  'EXTERNAL_ADB_BROKER_SECRET',
  'EXTERNAL_ADB_BROKER_URL',
  'FIREWALL_POLICY_BOOTSTRAP',
  'ORCHESTRATOR_SHARED_SECRET',
  'REBROID_SUPERVISOR_PID',
  'RUNTIME_LOGS_DIR',
  'SETTINGS_PATH',
  'STREAM_RELAY_SOCKET',
  'UPLOADS_DIR',
  'WORKFLOW_INPUT_ENCRYPTION_KEYS_FILE',
] as const;

/** Answers the support check only, so the features that need an engine do not depend on the machine's own. */
const listenAsContainerEngine = (socketPath: string) =>
  new Promise<Server>((resolve, reject) => {
    const engine = createServer((request, response) => {
      const ping = request.url?.endsWith('/_ping');
      response.statusCode = ping ? 200 : 501;
      response.setHeader('content-type', 'application/json');
      response.end(ping ? '"OK"' : '{"message":"Not served by this test."}');
    });
    engine.once('error', reject);
    engine.listen(socketPath, () => resolve(engine));
  });

describe('AppModule', () => {
  let app: NestFastifyApplication | null = null;
  let engine: Server | null = null;
  let temporaryDirectory: string;
  let previousEnv: Partial<Record<(typeof envKeys)[number], string>>;

  beforeEach(async () => {
    previousEnv = Object.fromEntries(
      envKeys.map((key) => [key, process.env[key]]),
    );
    temporaryDirectory = await mkdtemp(join(tmpdir(), 'rebroid-app-'));
    process.env.DATABASE_PATH = join(temporaryDirectory, 'orchestrator.sqlite');
    process.env.BACKUPS_DIR = join(temporaryDirectory, 'backups');
    process.env.SETTINGS_PATH = join(temporaryDirectory, 'settings.json');
    process.env.UPLOADS_DIR = join(temporaryDirectory, 'uploads');
    process.env.RUNTIME_LOGS_DIR = join(temporaryDirectory, 'logs');
    process.env.ORCHESTRATOR_SHARED_SECRET = 'test-secret';
    process.env.DISPLAY_SIDECAR_AUTO_START = 'false';
    // Nothing listens there, so a request is refused at once.
    process.env.DISPLAY_SIDECAR_INTERNAL_BASE_URL = 'http://127.0.0.1:65535';
    process.env.FIREWALL_POLICY_BOOTSTRAP = 'false';
    process.env.DOCKER_SOCKET_PATH = join(temporaryDirectory, 'docker.sock');
    delete process.env.DOCKER_HOST;
    // A developer's .env may name a broker.
    delete process.env.EXTERNAL_ADB_BROKER_SECRET;
    delete process.env.EXTERNAL_ADB_BROKER_URL;
    delete process.env.REBROID_SUPERVISOR_PID;
    // Nothing listens there either.
    process.env.STREAM_RELAY_SOCKET = join(temporaryDirectory, 'relay.sock');
    engine = await listenAsContainerEngine(process.env.DOCKER_SOCKET_PATH);
  });

  afterEach(async () => {
    if (app) {
      // Turning a feature off saves its status in the background.
      await app.get(FeatureFlagsService).settleTeardowns();
      await app.close();
      app = null;
    }
    if (engine) {
      const closed = once(engine, 'close');
      engine.close();
      engine.closeAllConnections();
      await closed;
      engine = null;
    }
    for (const key of envKeys) {
      const value = previousEnv[key];
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
    await rm(temporaryDirectory, { recursive: true, force: true });
  });

  it('rejects a database initialized by the previous prerelease before writing the new workflow tables', async () => {
    const options = {
      type: 'better-sqlite3' as const,
      database: process.env.DATABASE_PATH!,
    };
    const legacy = await new DataSource(options).initialize();
    try {
      await legacy.query(
        'CREATE TABLE migrations (id integer PRIMARY KEY AUTOINCREMENT, timestamp bigint NOT NULL, name varchar NOT NULL)',
      );
      await legacy.query(
        'INSERT INTO migrations(timestamp,name) VALUES (?,?)',
        [1800000008000, 'InitializeSqliteSchema1800000008000'],
      );
      await legacy.query('CREATE TABLE android_devices (id text PRIMARY KEY)');
      await legacy.query('INSERT INTO android_devices(id) VALUES (?)', [
        'retained',
      ]);
    } finally {
      await legacy.destroy();
    }
    const current = new DataSource({
      ...options,
      migrations: orchestratorMigrations,
      migrationsRun: true,
    });
    await expect(current.initialize()).rejects.toThrow(
      'Unsupported orchestrator database schema',
    );
    const reopened = await new DataSource(options).initialize();
    try {
      expect(await reopened.query('SELECT id FROM android_devices')).toEqual([
        { id: 'retained' },
      ]);
      expect(
        await reopened.query('SELECT count(*) AS count FROM migrations'),
      ).toEqual([{ count: 1 }]);
    } finally {
      await reopened.destroy();
    }
  });

  it('serves the console revocation behind the shared secret, whether or not virtual machines are on', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(
      createFastifyAdapter(),
    );
    await configureFastifyPlatform(app);
    await app.init();
    const url = '/api/v1/virtual-machines/console/sessions/revoke';
    const payload = { ownerUserIds: ['alice'] };

    expect(
      (await app.inject({ method: 'POST', url, payload })).statusCode,
    ).toBe(401);
    expect(
      (
        await app.inject({
          method: 'POST',
          url,
          payload,
          headers: { 'x-orchestrator-secret': 'wrong' },
        })
      ).statusCode,
    ).toBe(401);
    const revoked = await app.inject({
      method: 'POST',
      url,
      payload,
      headers: { 'x-orchestrator-secret': 'test-secret' },
    });
    expect(revoked.statusCode).toBe(200);
    expect(revoked.json()).toEqual({ revoked: 0 });
  });

  it('keeps one live stream open while virtual machines are switched, until its account is revoked', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(
      createFastifyAdapter(),
    );
    await configureFastifyPlatform(app);
    await registerRawRoutes(app);
    await app.init();
    const post = (url: string, payload: object, secret = 'test-secret') =>
      app!.inject({
        method: 'POST',
        url: `/api/v1/events/${url}`,
        payload,
        headers: { 'x-orchestrator-secret': secret },
      });
    const grant = {
      userId: 'alice',
      scope: 'owner',
      feeds: ['feature.virtual-machines'],
    };
    const owners = { ownerUserIds: ['alice'] };
    expect((await post('token', grant, 'wrong')).statusCode).toBe(401);
    expect((await post('revoke', owners, 'wrong')).statusCode).toBe(401);
    expect((await post('token', { ...grant, feeds: ['x'] })).statusCode).toBe(
      400,
    );
    const minted = await post('token', grant);
    expect(minted.statusCode).toBe(201);

    const frames: {
      type: string;
      topic?: string;
      event?: { kind: string };
    }[] = [];
    const closed: [number, string][] = [];
    await app
      .getHttpAdapter()
      .getInstance()
      .injectWS(
        `/api/v1/events/ws?token=${minted.json<{ token: string }>().token}`,
        {},
        {
          onInit: (socket) => {
            socket.on('message', (data: Buffer) =>
              frames.push(JSON.parse(data.toString()) as (typeof frames)[0]),
            );
            socket.once('close', (code, reason) =>
              closed.push([code, reason.toString()]),
            );
          },
        },
      );
    const until = async (done: () => boolean) => {
      while (!done()) await new Promise((resolve) => setTimeout(resolve, 5));
    };
    const heard = async (count: number) => {
      await until(() => frames.length >= count);
      return frames.map(
        ({ type, topic, event }) => event?.kind ?? topic ?? type,
      );
    };
    expect(await heard(1)).toEqual(['ready']);

    const enabled = await app.inject({
      method: 'PATCH',
      url: '/api/v1/features',
      headers: { 'x-orchestrator-secret': 'test-secret' },
      payload: {
        revision: 0,
        changes: [{ key: 'feature.virtual-machines', enabled: true }],
      },
    });
    expect(enabled.statusCode).toBe(200);
    expect(await heard(3)).toEqual(['ready', 'snapshot', 'features']);

    expect((await post('revoke', owners)).statusCode).toBe(204);
    await until(() => closed.length > 0);
    expect(closed).toEqual([[1008, 'Live events were revoked.']]);
  });

  it('serves the pages that are not about Docker, and account revocation, without a container engine', async () => {
    engine?.close();
    engine = null;
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(
      createFastifyAdapter(),
    );
    await configureFastifyPlatform(app);
    await app.init();
    const headers = { 'x-orchestrator-secret': 'test-secret' };
    const get = (url: string) => app!.inject({ method: 'GET', url, headers });
    const post = (url: string, payload: object) =>
      app!.inject({ method: 'POST', url: `/api/v1${url}`, headers, payload });

    // Docker and Android are on by default, so a deployment that lost its socket is not ready.
    expect((await get('/health/ready')).json()).toMatchObject({ ok: false });
    expect(
      (
        await post('/features/usage-setup', {
          revision: 0,
          selection: ['virtual-machines'],
        })
      ).statusCode,
    ).toBe(200);
    expect((await get('/health/ready')).json()).toMatchObject({ ok: true });

    for (const url of [
      '/platform/system-resources',
      '/platform/system-resources/capacity',
      '/platform/logging/entries',
    ]) {
      const response = await get(`/api/v1${url}`);
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({
        unavailable: 'feature_unsupported',
      });
    }
    expect((await get('/api/v1/diagnostics')).json()).toMatchObject({
      ok: true,
      docker: false,
      services: {
        docker: { ok: false, status: 'disabled' },
        // A silent relay does not make the deployment unhealthy.
        'stream-relay': { 'stream-relay': { ok: false, status: 'unhealthy' } },
      },
    });
    expect(
      (await get('/api/v1/scheduled-tasks/actions'))
        .json<{ type: string }[]>()
        .filter(({ type }) => type.startsWith('prune_')),
    ).toEqual([]);

    // Run history reads the database alone; the device names beside it belong to Android.
    const history = await post('/automations/runs/history/search', {
      ownerUserId: 'alice',
    });
    expect(history.statusCode).toBe(200);
    expect(history.json()).toMatchObject({ items: [] });

    const audit = await get('/api/v1/platform/security-audit');
    expect(
      audit.json<{ checks: { id: string }[] }>().checks.map(({ id }) => id),
    ).toEqual([
      'kernel_updates',
      'unprivileged_bpf',
      'host_virtualization',
      'vm_console_limits',
    ]);

    // Without an engine, only a finished teardown shows that no session is left.
    await app.get(FeatureFlagsService).settleTeardowns();
    const owners = { ownerUserIds: ['alice'] };
    for (const url of [
      '/platform/display-sidecar/sessions/revoke',
      '/devices/external/viewer-sessions/revoke',
    ]) {
      const response = await post(url, owners);
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ released: 0 });
    }
  });

  it('registers these routes outside Nest and refuses those of a feature that is off', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(
      createFastifyAdapter(),
    );
    await configureFastifyPlatform(app);
    const fastify = app.getHttpAdapter().getInstance();
    const routes: string[] = [];
    fastify.addHook('onRoute', ({ method, url }) => {
      if (method !== 'HEAD') routes.push(`${String(method)} ${url}`);
    });
    await registerRawRoutes(app);
    const rawRoutes = [...routes].sort();
    await app.init();
    expect(rawRoutes).toEqual([
      'GET /api/v1/events/ws',
      'GET /backups/transfer/files/:fileName',
      'GET /console/remote/sessions/:id',
      'GET /console/vm/sessions/:id',
      'GET /container-workspaces/streams/:id/session',
      'GET /container-workspaces/streams/:id/socket',
      'GET /host-agents/connect',
      'GET /terminal/docker/containers/:id',
      'POST /backups/transfer/upload',
      'POST /container-workspaces/streams/:id/upload',
      'POST /virtual-machines/transfer/volumes',
    ]);

    const changed = await app.inject({
      method: 'PATCH',
      url: '/api/v1/features',
      headers: { 'x-orchestrator-secret': 'test-secret' },
      payload: {
        revision: 0,
        changes: [
          { key: 'feature.android', enabled: false },
          { key: 'feature.docker', enabled: false },
        ],
      },
    });
    expect(changed.statusCode).toBe(200);

    // Web lets the browser do everything, so only the orchestrator can refuse.
    const web = jest.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve(
        Response.json({
          userId: 'alice',
          accountSessionId: randomUUID(),
          label: 'Alice',
        }),
      ),
    );
    const headers = {
      host: 'rebroid.example.com',
      origin: 'https://rebroid.example.com',
      cookie: 'next-auth.session-token=abc',
    };
    const closed = (path: string) =>
      new Promise<[number, string]>((resolve, reject) => {
        fastify
          .injectWS(
            path,
            { headers },
            {
              onInit: (socket) =>
                socket.once('close', (code, reason) =>
                  resolve([code, reason.toString()]),
                ),
            },
          )
          .catch(reject);
      });
    try {
      // Live events and backups are always on; they ask for a token or a session.
      await expect(closed('/api/v1/events/ws?token=unknown')).resolves.toEqual([
        1008,
        'Live events are not authorized.',
      ]);
      for (const kind of ['vm', 'remote'])
        await expect(
          closed(`/console/${kind}/sessions/${randomUUID()}`),
        ).resolves.toEqual([1008, 'denied']);
      await expect(
        closed(
          `/terminal/docker/containers/${'a'.repeat(64)}?startedAt=2026-01-01T00:00:00Z`,
        ),
      ).resolves.toEqual([1008, 'Docker administration is turned off.']);
      const upload = await app.inject({
        method: 'POST',
        url: `/virtual-machines/transfer/volumes?host=local&pool=${randomUUID()}&name=disk.raw`,
        headers: {
          ...headers,
          'x-rebroid-volume-upload': '1',
          'content-type': 'application/octet-stream',
        },
        payload: Buffer.from('image'),
      });
      expect(upload.statusCode).toBe(409);
      expect(upload.json()).toMatchObject({ code: 'feature_disabled' });
    } finally {
      web.mockRestore();
    }
  });

  it('serves the backup API behind the shared secret', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(
      createFastifyAdapter(),
    );
    await configureFastifyPlatform(app);
    await app.init();
    const headers = { 'x-orchestrator-secret': 'test-secret' };
    const requestedBy = { userId: 'admin', label: 'Admin' };

    expect(
      (await app.inject({ method: 'GET', url: '/api/v1/backups/files' }))
        .statusCode,
    ).toBe(401);
    const files = await app.inject({
      method: 'GET',
      headers,
      url: '/api/v1/backups/files',
    });
    expect(files.statusCode).toBe(200);
    expect(files.json()).toEqual([]);

    const estimate = await app.inject({
      method: 'POST',
      headers,
      url: '/api/v1/backups/estimate',
      payload: { includeApks: false },
    });
    expect(estimate.statusCode).toBe(200);
    expect(estimate.json()).toMatchObject({ devices: [], fits: true });

    const unknownOption = await app.inject({
      method: 'POST',
      headers,
      url: '/api/v1/backups/jobs',
      payload: {
        options: { encryptEverything: true },
        passphrase: 'correct horse battery',
        requestedBy,
      },
    });
    expect(unknownOption.statusCode).toBe(400);

    const created = await app.inject({
      method: 'POST',
      headers,
      url: '/api/v1/backups/jobs',
      payload: {
        options: { includeApks: false },
        passphrase: 'correct horse battery',
        requestedBy,
      },
    });
    expect(created.statusCode).toBe(201);
    const job = created.json<{ id: string }>();
    expect(created.json()).toMatchObject({
      status: 'queued',
      phase: 'awaiting_web_snapshot',
      options: { includeApks: false, includeDeviceData: false },
      ownerLabel: 'Admin',
    });
    const busy = await app.inject({
      method: 'POST',
      headers,
      url: '/api/v1/backups/jobs',
      payload: { passphrase: 'correct horse battery', requestedBy },
    });
    expect(busy.statusCode).toBe(409);
    expect(busy.json()).toMatchObject({ code: 'backup_in_progress' });

    const cancelled = await app.inject({
      method: 'POST',
      headers,
      url: `/api/v1/backups/jobs/${job.id}/cancel`,
    });
    expect(cancelled.statusCode).toBe(200);
    expect(cancelled.json()).toMatchObject({ status: 'cancelled' });
    const listed = await app.inject({
      method: 'GET',
      headers,
      url: '/api/v1/backups/jobs',
    });
    expect(listed.json()).toEqual([
      expect.objectContaining({ id: job.id, status: 'cancelled' }),
    ]);
    expect(
      (
        await app.inject({
          method: 'DELETE',
          headers,
          url: '/api/v1/backups/files/rebroid-backup-20261213T100000Z.zip',
        })
      ).statusCode,
    ).toBe(404);
  });

  it('serves the restore API behind the shared secret', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(
      createFastifyAdapter(),
    );
    await configureFastifyPlatform(app);
    await app.init();
    const headers = { 'x-orchestrator-secret': 'test-secret' };

    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/backups/restore/status',
        })
      ).statusCode,
    ).toBe(401);
    const status = await app.inject({
      method: 'GET',
      headers,
      url: '/api/v1/backups/restore/status',
    });
    expect(status.json()).toEqual({ state: 'idle' });
    const eligibility = await app.inject({
      method: 'GET',
      headers,
      url: '/api/v1/backups/restore/setup-eligibility',
    });
    expect(eligibility.json()).toEqual({ empty: true, reasons: [] });
    expect(
      (
        await app.inject({
          method: 'GET',
          headers,
          url: '/api/v1/backups/restore/result',
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          method: 'POST',
          headers,
          url: '/api/v1/backups/restore/preflights',
          payload: {
            fileName: 'rebroid-backup-20261213T100000Z.zip',
            passphrase: 'correct horse battery',
          },
        })
      ).statusCode,
    ).toBe(404);
    const restore = await app.inject({
      method: 'POST',
      headers,
      url: '/api/v1/backups/restore',
      payload: {
        preflightId: randomUUID(),
        keepCurrentDeviceData: true,
        entryPoint: 'console',
        requestedBy: { userId: 'admin', label: 'Admin' },
      },
    });
    expect(restore.statusCode).toBe(409);
    expect(restore.json()).toMatchObject({
      code: 'restore_requires_supervisor',
    });
  });

  it('stays healthy while a missing keyring blocks webhook secret operations', async () => {
    setWorkflowKeyring(null);
    const keyFile = join(temporaryDirectory, 'missing-keyring');
    process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS_FILE = keyFile;
    const database = await new DataSource({
      type: 'better-sqlite3',
      database: process.env.DATABASE_PATH!,
      migrations: orchestratorMigrations,
      migrationsRun: true,
    }).initialize();
    try {
      await database.query(
        'INSERT INTO workflow_webhooks(id, ownerUserId, name, digest, sealedCapability) VALUES(?,?,?,?,?)',
        [
          randomUUID(),
          'owner',
          'Unrecoverable without key',
          'test-digest',
          'sealed-fixture',
        ],
      );
    } finally {
      await database.destroy();
    }
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(
      createFastifyAdapter(),
    );
    await configureFastifyPlatform(app);
    await app.init();
    expect(
      (await app.inject({ method: 'GET', url: '/health/live' })).statusCode,
    ).toBe(200);
    const headers = { 'x-orchestrator-secret': 'test-secret' };
    const summaries = await app.inject({
      method: 'GET',
      headers,
      url: '/api/v1/workflow-webhooks/summaries?ownerUserId=owner',
    });
    expect(summaries.statusCode).toBe(200);
    const create = await app.inject({
      method: 'POST',
      headers,
      url: '/api/v1/workflow-webhooks?ownerUserId=owner',
      payload: { name: 'New' },
    });
    expect(create.statusCode).toBe(503);
    expect(create.json()).toMatchObject({ code: 'webhook_key_unavailable' });
    await expect(
      app.get(AiProviderSettingsService).createProvider({
        id: 'keyed',
        label: 'Keyed',
        kind: 'openai-compatible',
        baseUrl: 'https://example.test/v1',
        apiKey: 'test-key',
        enabled: true,
        models: [],
      }),
    ).rejects.toMatchObject({ response: { code: 'ai_key_unavailable' } });
    await expect(stat(keyFile)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('seals the plain AI provider keys of an earlier release when it starts', async () => {
    setWorkflowKeyring(null);
    process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS_FILE = join(
      temporaryDirectory,
      'input-keys',
    );
    const settingsPath = process.env.SETTINGS_PATH!;
    await writeFile(
      settingsPath,
      JSON.stringify({
        formatVersion: 1,
        aiProviders: [
          {
            id: 'primary',
            label: 'Primary',
            kind: 'openai-compatible',
            baseUrl: 'https://example.test/v1',
            apiKey: 'plain-test-key',
            enabled: true,
            models: [],
          },
        ],
      }),
    );
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(
      createFastifyAdapter(),
    );
    await configureFastifyPlatform(app);
    await app.init();

    const settings = await readFile(settingsPath, 'utf8');
    expect(settings).not.toContain('plain-test-key');
    expect(JSON.parse(settings)).toMatchObject({
      formatVersion: 3,
      aiProviders: [{ id: 'primary', apiKey: { data: expect.any(String) } }],
    });
  });

  it('preserves stored workflow results when recovering an interrupted run', async () => {
    const results = [{ stepId: 'first' }, { stepId: 'second' }];
    const database = await new DataSource({
      type: 'better-sqlite3',
      database: join(temporaryDirectory, 'orchestrator.sqlite'),
      migrations: orchestratorMigrations,
      migrationsRun: true,
    }).initialize();
    try {
      await database.query(
        `INSERT INTO automation_runs
           (id, automationId, ownerUserId, targetDeviceId, trigger, status,
            lastEventSequence)
         VALUES ('run', 'workflow', 'owner', 'app', 'manual', 'running', 1)`,
      );
      for (const [index, result] of results.entries()) {
        await database.query(
          `INSERT INTO automation_run_step_results (runId, sequence, resultJson)
           VALUES ('run', ?, ?)`,
          [index + 1, JSON.stringify(result)],
        );
      }
      await database.query(
        `INSERT INTO automation_run_events
           (id, runId, ownerUserId, sequence, type, message)
         VALUES ('started', 'run', 'owner', 1, 'run.started', 'Started')`,
      );
    } finally {
      await database.destroy();
    }

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(
      createFastifyAdapter(),
    );
    await configureFastifyPlatform(app);
    await app.init();

    const runs = app.get(AutomationRunsRepository);
    const recovered = await runs.findByOwnerAndId('owner', 'run');
    expect(recovered).toMatchObject({ status: 'failed', lastEventSequence: 2 });
    expect(JSON.parse(recovered?.stepResultsJson ?? 'null')).toEqual(results);
    const route = '/api/v1/automations/runs/run/events/conversation';
    const headers = { 'x-orchestrator-secret': 'test-secret' };
    const conversation = await app.inject({
      method: 'GET',
      url: `${route}?ownerUserId=owner`,
      headers,
    });
    expect(conversation.statusCode).toBe(200);
    expect(conversation.json()).toMatchObject([
      { sequence: 1, type: 'run.started' },
      { sequence: 2, type: 'run.failed' },
    ]);
    const foreign = await app.inject({
      method: 'GET',
      url: `${route}?ownerUserId=someone-else`,
      headers,
    });
    expect(foreign.statusCode).toBe(404);
  });

  it('boots with Fastify and initializes the SQLite schema', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication<NestFastifyApplication>(
      createFastifyAdapter(),
    );
    await configureFastifyPlatform(app);
    await app.init();
    await app.getHttpAdapter().getInstance().ready();

    const scheduledTasks = await app.inject({
      method: 'GET',
      url: '/api/v1/scheduled-tasks',
      headers: { 'x-orchestrator-secret': 'test-secret' },
    });
    expect(scheduledTasks.statusCode).toBe(200);
    const seeded = scheduledTasks.json<ScheduledTask[]>();
    expect(
      Object.fromEntries(
        seeded.map((task) => [task.predefinedKey, task.actionType]),
      ),
    ).toEqual({
      'clean-orphaned-apk-files': 'clean_orphaned_apk_files',
      'prune-docker-images': 'prune_images',
      'clean-runtime-logs': 'clean_runtime_logs',
      'clean-workflow-history': 'clean_workflow_history',
      'clean-interrupted-image-builds': 'clean_interrupted_image_builds',
      'clean-image-build-history': 'clean_image_build_history',
      'prune-stopped-containers': 'prune_containers',
      'prune-unused-networks': 'prune_networks',
      'prune-unused-volumes': 'prune_volumes',
      'full-docker-cleanup': 'prune_all',
      'measure-docker-volume-sizes': 'measure_volume_sizes',
    });
    const actions = await app.inject({
      method: 'GET',
      url: '/api/v1/scheduled-tasks/actions',
      headers: { 'x-orchestrator-secret': 'test-secret' },
    });
    expect(
      actions
        .json<Array<{ type: string }>>()
        .map(({ type }) => type)
        .sort(),
    ).toEqual(
      [
        'clean_orphaned_apk_files',
        'prune_images',
        'prune_containers',
        'prune_networks',
        'prune_volumes',
        'prune_all',
        'clean_runtime_logs',
        'clean_workflow_history',
        'clean_interrupted_image_builds',
        'clean_image_build_history',
        'measure_volume_sizes',
      ].sort(),
    );
    const historyTask = scheduledTasks
      .json<ScheduledTask[]>()
      .find((task) => task.predefinedKey === 'clean-workflow-history');
    expect(historyTask).toMatchObject({
      enabled: true,
      payload: { retentionDays: 7 },
    });
    const retentionUpdate = await app.inject({
      method: 'PATCH',
      url: `/api/v1/scheduled-tasks/${historyTask?.id}`,
      headers: { 'x-orchestrator-secret': 'test-secret' },
      payload: { payload: { retentionDays: 14 } },
    });
    expect(retentionUpdate.statusCode).toBe(200);
    expect(retentionUpdate.json()).toMatchObject({
      enabled: true,
      cronExpression: historyTask?.cronExpression,
      nextRunAt: historyTask?.nextRunAt,
      payload: { retentionDays: 14 },
    });
    const database = app.get(DataSource);
    const applied = (await database.query(
      'SELECT name FROM migrations ORDER BY id',
    )) as Array<{ name: string }>;
    expect(applied.map(({ name }) => name)).toEqual(
      knownOrchestratorMigrationNames(),
    );
    await database.query(
      `INSERT INTO automation_runs
         (id, automationId, ownerUserId, targetDeviceId, trigger, status, completedAt)
       VALUES
         ('expired', 'workflow', 'owner', 'app', 'manual', 'success', datetime('now', '-15 days')),
         ('retained', 'workflow', 'owner', 'app', 'manual', 'success', datetime('now', '-10 days'))`,
    );
    const retentionRun = await app.inject({
      method: 'POST',
      url: `/api/v1/scheduled-tasks/${historyTask?.id}/run`,
      headers: { 'x-orchestrator-secret': 'test-secret' },
    });
    expect(retentionRun.statusCode).toBe(201);
    expect(retentionRun.json()).toMatchObject({ lastStatus: 'success' });
    const runs = app.get(AutomationRunsRepository);
    await expect(runs.findByOwnerAndId('owner', 'expired')).resolves.toBeNull();
    await expect(
      runs.findByOwnerAndId('owner', 'retained'),
    ).resolves.toMatchObject({ id: 'retained' });

    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/settings',
      headers: {
        'x-orchestrator-secret': 'test-secret',
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');

    const headers = { 'x-orchestrator-secret': 'test-secret' };
    const latestBuildUrl = '/api/v1/platform/container-images/builds/latest';
    const [latestBuild, invalidBuildKind] = await Promise.all([
      app.inject({
        method: 'GET',
        url: `${latestBuildUrl}?buildKind=dockerfile_overlay`,
        headers,
      }),
      app.inject({
        method: 'GET',
        url: `${latestBuildUrl}?buildKind=unknown`,
        headers,
      }),
    ]);
    expect(latestBuild.statusCode).toBe(200);
    expect(latestBuild.json()).toEqual({ job: null });
    expect(invalidBuildKind.statusCode).toBe(400);

    expect(response.json()).toMatchObject({ removeRuntimeOnStop: false });
    const renderingUrl = '/api/v1/settings/android-rendering';
    const rendering = await app.inject({
      method: 'GET',
      url: renderingUrl,
      headers,
    });
    expect(rendering.statusCode).toBe(200);
    expect(rendering.json()).toEqual({ mode: 'software', renderDevice: null });
    for (const renderDevice of [
      null,
      '/dev/dri/../sda',
      '/dev/dri/renderD128\n',
    ]) {
      const invalid = await app.inject({
        method: 'PUT',
        url: renderingUrl,
        headers,
        payload: { mode: 'host', renderDevice },
      });
      expect(invalid.statusCode).toBe(400);
    }
    const saved = await app.inject({
      method: 'PUT',
      url: renderingUrl,
      headers,
      payload: { mode: 'host', renderDevice: '/dev/dri/renderD128' },
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toEqual({
      mode: 'host',
      renderDevice: '/dev/dri/renderD128',
    });
    const cleanupSettings = await app.inject({
      method: 'PATCH',
      url: '/api/v1/settings',
      headers,
      payload: { removeRuntimeOnStop: true },
    });
    expect(cleanupSettings.statusCode).toBe(200);
    expect(cleanupSettings.json()).toMatchObject({
      removeRuntimeOnStop: true,
      androidRendering: saved.json(),
    });
    const unrelated = await app.inject({
      method: 'PATCH',
      url: '/api/v1/settings',
      headers,
      payload: { maxApkUploadSizeMb: 128 },
    });
    expect(unrelated.json()).toMatchObject({ removeRuntimeOnStop: true });

    const aiCatalog = await app.inject({
      method: 'GET',
      url: '/api/v1/settings/ai-model-catalog',
      headers,
    });
    expect(aiCatalog.statusCode).toBe(409);
    expect(aiCatalog.json()).toMatchObject({
      code: 'feature_disabled',
      feature: 'feature.ai',
    });

    await database.query(`
      INSERT INTO automations (id, ownerUserId, name, definitionJson)
      VALUES ('named', 'owner-1', 'Visible workflow', '{}'),
             ('foreign', 'owner-2', 'Private workflow', '{}')
    `);
    await database.query(`
      INSERT INTO automation_runs
        (id, automationId, ownerUserId, targetDeviceId, trigger, status, createdAt)
      VALUES ('queued', 'named', 'owner-1', 'app-1', 'manual', 'queued', '2026-01-04'),
             ('ad-hoc', 'ephemeral-ai-1', 'owner-1', 'app-2', 'manual', 'running', '2026-01-03'),
             ('unknown', 'foreign', 'owner-1', 'app-3', 'manual', 'running', '2026-01-02'),
             ('other-owner', 'foreign', 'owner-2', 'app-4', 'manual', 'running', '2026-01-01'),
             ('completed', 'named', 'owner-1', 'app-1', 'manual', 'success', '2026-01-01')
    `);
    const activeRunsUrl = '/api/v1/automations/runs/active?ownerUserId=owner-1';
    const activeRuns = await app.inject({
      method: 'GET',
      url: activeRunsUrl,
      headers,
    });
    expect(activeRuns.statusCode).toBe(200);
    const activeRun = {
      id: 'queued',
      automationId: 'named',
      targetDeviceId: 'app-1',
      targetKind: 'managed',
      status: 'queued',
      createdAt: '2026-01-04T00:00:00.000Z',
      workflowName: 'Visible workflow',
    };
    expect(activeRuns.json()).toEqual([
      activeRun,
      {
        ...activeRun,
        id: 'ad-hoc',
        automationId: 'ephemeral-ai-1',
        targetDeviceId: 'app-2',
        targetKind: 'managed',
        status: 'running',
        createdAt: '2026-01-03T00:00:00.000Z',
        workflowName: null,
      },
      {
        ...activeRun,
        id: 'unknown',
        automationId: 'foreign',
        targetDeviceId: 'app-3',
        targetKind: 'managed',
        status: 'running',
        createdAt: '2026-01-02T00:00:00.000Z',
        workflowName: null,
      },
    ]);

    const update = await app.inject({
      method: 'PATCH',
      url: '/api/v1/features',
      headers,
      payload: {
        revision: 0,
        changes: [
          { key: 'feature.ai', enabled: true },
          { key: 'feature.workflows', enabled: false },
        ],
      },
    });
    expect(update.statusCode).toBe(200);
    const [enabledAi, disabledWorkflows] = await Promise.all([
      app.inject({
        method: 'GET',
        url: '/api/v1/settings/ai-model-catalog',
        headers,
      }),
      app.inject({
        method: 'GET',
        url: '/api/v1/automations/grid?ownerUserId=owner-1',
        headers,
      }),
    ]);
    expect(enabledAi.statusCode).toBe(200);
    expect(disabledWorkflows.statusCode).toBe(409);
    expect(disabledWorkflows.json()).toMatchObject({
      code: 'feature_disabled',
      feature: 'feature.workflows',
    });

    const runsWithWorkflowsDisabled = await app.inject({
      method: 'GET',
      url: activeRunsUrl,
      headers,
    });
    expect(runsWithWorkflowsDisabled.statusCode).toBe(200);
    expect(runsWithWorkflowsDisabled.json()).toMatchObject([
      { ...activeRun, workflowName: null },
      { id: 'ad-hoc', workflowName: null },
      { id: 'unknown', workflowName: null },
    ]);

    const dataSource = app.get(DataSource);
    const deviceId = randomUUID();
    await dataSource.getRepository(AndroidApplication).insert({
      id: deviceId,
      name: 'Managed utility runtime',
      ownerUserId: 'owner-1',
      containerImage: 'utility:local',
      containerName: 'test-runtime',
      networkName: 'test-network',
      volumeName: 'test-volume',
    });
    for (const path of ['/devices', '/devices/gallery']) {
      const response = await app.inject({
        url: `/api/v1${path}?ownerUserId=owner-1`,
        headers,
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual([
        expect.objectContaining({ id: deviceId, kind: 'managed' }),
      ]);
    }
    const device = await app.inject({
      url: `/api/v1/devices/${deviceId}`,
      headers,
    });
    expect(device.json()).toMatchObject({
      id: deviceId,
      kind: 'managed',
      runtime: { kind: 'generic', containerId: null },
    });
    await expect(
      dataSource.query('UPDATE android_devices SET kind = ? WHERE id = ?', [
        'external',
        deviceId,
      ]),
    ).rejects.toThrow('CHECK constraint failed');

    const schemaQueryRunner = dataSource.createQueryRunner();
    try {
      for (const entity of dataSource.entityMetadatas) {
        const table = await schemaQueryRunner.getTable(entity.tableName);
        expect(table?.columns.map((column) => column.name)).toEqual(
          expect.arrayContaining(
            entity.columns
              .filter((column) => !column.isVirtualProperty)
              .map((column) => column.databaseName),
          ),
        );
      }
    } finally {
      await schemaQueryRunner.release();
    }
    const journalMode = (await dataSource.query(
      'PRAGMA journal_mode',
    )) as Array<{
      journal_mode: string;
    }>;
    const busyTimeout = (await dataSource.query(
      'PRAGMA busy_timeout',
    )) as Array<{
      timeout: number;
    }>;
    expect(journalMode[0]?.journal_mode.toLowerCase()).toBe('wal');
    expect(busyTimeout[0]?.timeout).toBe(5000);

    const indexes = (await dataSource.query(
      `SELECT name, sql FROM sqlite_master WHERE type = 'index'`,
    )) as Array<{ name: string; sql: string | null }>;
    expect(indexes.map((index) => index.name)).toEqual(
      expect.arrayContaining([
        'android_devices_owner_created_idx',
        'automation_runs_active_target_unique',
        'automation_run_events_run_sequence_unique',
      ]),
    );
    expect(
      indexes.find(
        (index) => index.name === 'automation_runs_active_target_unique',
      )?.sql,
    ).toContain("status IN ('queued', 'running')");

    const queryPlan = (await dataSource.query(
      `EXPLAIN QUERY PLAN
       SELECT * FROM automation_runs
       WHERE ownerUserId = ? AND automationId = ?
       ORDER BY createdAt DESC LIMIT 50`,
      ['owner-1', 'automation-1'],
    )) as Array<{ detail: string }>;
    expect(
      queryPlan.some((row) =>
        row.detail.includes('automation_runs_owner_automation_created_idx'),
      ),
    ).toBe(true);

    const reservedTargetId = randomUUID();
    const reservations = await Promise.allSettled(
      [randomUUID(), randomUUID()].map((id) =>
        dataSource.query(
          `INSERT INTO automation_runs
           (id, automationId, ownerUserId, targetDeviceId, trigger, status)
           VALUES (?, ?, ?, ?, 'manual', 'queued')`,
          [id, randomUUID(), 'owner-1', reservedTargetId],
        ),
      ),
    );
    expect(
      reservations.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    expect(
      reservations.filter((result) => result.status === 'rejected'),
    ).toHaveLength(1);

    const lifecycleReservations = await Promise.allSettled(
      [randomUUID(), randomUUID()].map((id) =>
        dataSource.query(
          `INSERT INTO android_device_lifecycle_jobs
           (id, deviceId, kind, status)
           VALUES (?, ?, 'start', 'pending')`,
          [id, 'app-with-reserved-lifecycle'],
        ),
      ),
    );
    expect(
      lifecycleReservations.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    expect(
      lifecycleReservations.filter((result) => result.status === 'rejected'),
    ).toHaveLength(1);

    const runId = randomUUID();
    await dataSource.query(
      `INSERT INTO automation_runs
       (id, automationId, ownerUserId, targetDeviceId, trigger, status)
       VALUES (?, ?, ?, ?, 'manual', 'running')`,
      [runId, randomUUID(), 'owner-1', randomUUID()],
    );
    const events = app.get(AutomationRunEventsRepository);
    const appended = await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        events.appendWhileRunning({
          runId,
          ownerUserId: 'owner-1',
          type: 'step.progress',
          message: `event-${index}`,
        }),
      ),
    );
    expect(
      appended.map((event) => event?.sequence ?? 0).sort((a, b) => a - b),
    ).toEqual(Array.from({ length: 20 }, (_, index) => index + 1));
    await expect(
      events.listReplayPage('owner-1', runId, 10, Number.MAX_SAFE_INTEGER),
    ).resolves.toHaveLength(10);
    const history = app.get(AutomationRunsRepository);
    await expect(history.deleteByIds('owner-1', [])).resolves.toBe(0);
    await expect(history.deleteByIds('owner-1', [runId])).resolves.toBe(1);
    await expect(
      events.listReplayPage('owner-1', runId, 0, Number.MAX_SAFE_INTEGER),
    ).resolves.toEqual([]);
  });
});
