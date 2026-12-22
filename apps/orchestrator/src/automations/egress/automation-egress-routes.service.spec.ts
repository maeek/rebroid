import { ConflictException, NotFoundException } from '@nestjs/common';
import { SerializedSqliteDataSource } from '../../database/serialized-sqlite-data-source';
import { orchestratorMigrations } from '../../database/migrations';
import { errorBody } from '../../common/errors/error-body';
import { AutomationRunEgressRestore } from '../entities/automation-run-egress-restore.entity';
import { AutomationRunStatus } from '../entities/automation-run.entity';
import { AutomationRunEgressRestoresRepository } from '../persistence/automation-run-egress-restores.repository';
import type { EgressGatewayState } from '../../egress-gateways/contracts/egress-gateways.port';
import type { AutomationDefinition } from '@rebroid/core/automation/definition';
import { readStoredAutomationDefinition } from '../definition/stored-automation-definition';
import { AutomationEgressRoutesService } from './automation-egress-routes.service';

type Gateway = { id: string; name: string; state: EgressGatewayState };

let db: SerializedSqliteDataSource;

beforeEach(async () => {
  db = await new SerializedSqliteDataSource({
    type: 'better-sqlite3',
    database: ':memory:',
    entities: [AutomationRunEgressRestore],
    migrations: orchestratorMigrations,
    migrationsRun: true,
  }).initialize();
});

afterEach(async () => {
  await db.destroy();
});

const setup = () => {
  const routes = new Map<string, string | null>([['phone', null]]);
  const events: string[] = [];
  const gateways = new Map<string, Gateway>([
    ['gw-nl', { id: 'gw-nl', name: 'Netherlands', state: 'connected' }],
    ['gw-de', { id: 'gw-de', name: 'Germany', state: 'connected' }],
  ]);
  const exitIps = new Map<string, string[]>();
  const activeRuns = new Set<string>();
  const enabled = new Set(['feature.firewall', 'feature.egress-gateways']);
  let busyFor = 0;
  const repository = new AutomationRunEgressRestoresRepository(
    db.getRepository(AutomationRunEgressRestore),
  );
  const recordIfAbsent = repository.recordIfAbsent.bind(repository);
  jest
    .spyOn(repository, 'recordIfAbsent')
    .mockImplementation(async (runId, deviceId, previous) => {
      events.push(`record ${runId} ${previous ?? 'direct'}`);
      await recordIfAbsent(runId, deviceId, previous);
    });
  const apps = {
    get: jest.fn(async (id: string) => ({
      id,
      egressGatewayId: routes.get(id) ?? null,
    })),
    setEgressRoute: jest.fn(
      async (
        id: string,
        gatewayId: string | null,
        change: {
          beforeChange?: (previous: string | null) => Promise<void>;
        } = {},
      ) => {
        if (!routes.has(id)) throw new NotFoundException('Device not found.');
        if (busyFor > 0) {
          busyFor -= 1;
          throw new ConflictException(
            errorBody('application_busy', 'Busy.', { retryable: true }),
          );
        }
        if (gatewayId !== null && !gateways.has(gatewayId))
          throw new Error('Choose an existing egress gateway.');
        await change.beforeChange?.(routes.get(id) ?? null);
        events.push(`switch ${id} ${gatewayId ?? 'direct'}`);
        routes.set(id, gatewayId);
        return {
          egressGatewayId: gatewayId,
          networkPolicyStatus: 'applied',
          networkPolicyMessage: 'Applied.',
        };
      },
    ),
  };
  let pendingRestores: ((gatewayId?: string) => Promise<string[]>) | undefined;
  const unregisterPendingRestores = jest.fn();
  const egressGateways = {
    describeGateways: jest.fn(
      async (ids: readonly string[]) =>
        new Map(
          ids.flatMap((id) => {
            const gateway = gateways.get(id);
            return gateway ? [[id, { ...gateway }] as const] : [];
          }),
        ),
    ),
    registerPendingRestores: jest.fn(
      (source: (gatewayId?: string) => Promise<string[]>) => {
        pendingRestores = source;
        return unregisterPendingRestores;
      },
    ),
    findGateway: jest.fn(
      async (idOrName: string) =>
        gateways.get(idOrName) ??
        [...gateways.values()].find(({ name }) => name === idOrName) ??
        null,
    ),
    testConnection: jest.fn(async (id: string) => {
      const queue = exitIps.get(id) ?? [];
      const exitIp = queue.length > 1 ? queue.shift()! : queue[0];
      if (!exitIp) throw new Error('Exit IP test failed.');
      return { exitIp, country: 'NL', testedAt: new Date().toISOString() };
    }),
  };
  const runs = {
    findById: jest.fn(async (id: string) => ({
      id,
      status: activeRuns.has(id)
        ? AutomationRunStatus.Running
        : AutomationRunStatus.Failed,
    })),
  };
  const features = {
    isEnabled: (key: string) => enabled.has(key),
    assertEnabled: (key: string) => {
      if (!enabled.has(key)) throw new ConflictException(`${key} is off.`);
    },
  };
  const service = new AutomationEgressRoutesService(
    repository,
    runs as never,
    apps as never,
    egressGateways as never,
    features as never,
  );
  service.onModuleInit();
  Object.assign(service.timing, {
    pollMs: 1,
    connectedTimeoutMs: 50,
    exitIpPollMs: 1,
    exitIpTimeoutMs: 50,
    busyRetryMs: 1,
    busyTimeoutMs: 200,
    retryInitialMs: 60_000,
  });
  return {
    service,
    routes,
    events,
    gateways,
    exitIps,
    activeRuns,
    enabled,
    apps,
    egressGateways,
    repository,
    pendingRestores: (gatewayId?: string) => pendingRestores!(gatewayId),
    unregisterPendingRestores,
    busy: (attempts: number) => {
      busyFor = attempts;
    },
  };
};

const switchRoute = (
  service: AutomationEgressRoutesService,
  runId: string,
  gateway: string | null,
  extra: { waitForExitIpChange?: boolean; aiDriven?: boolean } = {},
) => service.setRunRoute({ runId, deviceId: 'phone', gateway, ...extra });

afterEach(() => {
  jest.restoreAllMocks();
});

describe('AutomationEgressRoutesService', () => {
  it('records the previous route before switching and resolves gateways by name', async () => {
    const { service, events, routes } = setup();

    const result = await switchRoute(service, 'run-1', 'Netherlands');

    expect(events).toEqual(['record run-1 direct', 'switch phone gw-nl']);
    expect(routes.get('phone')).toBe('gw-nl');
    expect(result).toMatchObject({
      gatewayId: 'gw-nl',
      gatewayName: 'Netherlands',
      state: 'connected',
    });
  });

  it('restores the route the run found, once, after several switches', async () => {
    const { service, events, routes } = setup();
    await switchRoute(service, 'run-1', 'gw-nl');
    await switchRoute(service, 'run-1', 'gw-de');

    await expect(service.restoreRun('run-1')).resolves.toBe(true);
    await expect(service.restoreRun('run-1')).resolves.toBe(true);

    expect(routes.get('phone')).toBeNull();
    expect(events.filter((event) => event.startsWith('switch'))).toEqual([
      'switch phone gw-nl',
      'switch phone gw-de',
      'switch phone direct',
    ]);
  });

  it('switches nothing when the record cannot be written', async () => {
    const { service, repository, routes } = setup();
    jest
      .spyOn(repository, 'recordIfAbsent')
      .mockRejectedValue(new Error('disk full'));

    await expect(switchRoute(service, 'run-1', 'gw-nl')).rejects.toThrow(
      'disk full',
    );
    expect(routes.get('phone')).toBeNull();
  });

  it('serializes two runs switching the same device', async () => {
    const { service, events, apps } = setup();
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const original = apps.setEgressRoute.getMockImplementation()!;
    apps.setEgressRoute.mockImplementationOnce(async (...args) => {
      await held;
      return original(...args);
    });

    const first = switchRoute(service, 'run-1', 'gw-nl');
    const second = switchRoute(service, 'run-2', 'gw-de');
    await new Promise((resolve) => setImmediate(resolve));
    expect(apps.setEgressRoute).toHaveBeenCalledTimes(1);
    release();
    await Promise.all([first, second]);

    // The second run first puts back what the finished first run changed.
    expect(events).toEqual([
      'record run-1 direct',
      'switch phone gw-nl',
      'switch phone direct',
      'record run-2 direct',
      'switch phone gw-de',
    ]);
  });

  it('waits for a busy policy gate instead of failing', async () => {
    const { service, busy, routes } = setup();
    busy(2);

    await switchRoute(service, 'run-1', 'gw-nl');

    expect(routes.get('phone')).toBe('gw-nl');
  });

  it('refuses a gateway that no longer exists', async () => {
    const { service, routes } = setup();

    await expect(switchRoute(service, 'run-1', 'Atlantis')).rejects.toThrow(
      'Egress gateway "Atlantis" does not exist.',
    );
    expect(routes.get('phone')).toBeNull();
  });

  it('fails after the bounded wait when the gateway does not connect', async () => {
    const { service, gateways } = setup();
    gateways.get('gw-nl')!.state = 'tunnel-down';

    await expect(switchRoute(service, 'run-1', 'gw-nl')).rejects.toThrow(
      'Egress gateway "Netherlands" did not connect (tunnel down).',
    );
  });

  it('refuses an AI-driven switch to a gateway that is not connected now', async () => {
    const { service, gateways, routes } = setup();
    gateways.get('gw-nl')!.state = 'reconnecting';

    await expect(
      switchRoute(service, 'run-1', 'gw-nl', { aiDriven: true }),
    ).rejects.toThrow('is reconnecting');
    expect(routes.get('phone')).toBeNull();
  });

  it('waits until the exit IP differs from the previous gateway', async () => {
    const { service, exitIps, routes } = setup();
    routes.set('phone', 'gw-nl');
    exitIps.set('gw-nl', ['198.51.100.1']);
    exitIps.set('gw-de', ['198.51.100.1', '198.51.100.1', '203.0.113.9']);

    const result = await switchRoute(service, 'run-1', 'gw-de', {
      waitForExitIpChange: true,
    });

    expect(result.exitIp).toBe('203.0.113.9');
  });

  it('fails when the exit IP never changes', async () => {
    const { service, exitIps, routes } = setup();
    routes.set('phone', 'gw-nl');
    exitIps.set('gw-nl', ['198.51.100.1']);
    exitIps.set('gw-de', ['198.51.100.1']);

    await expect(
      switchRoute(service, 'run-1', 'gw-de', { waitForExitIpChange: true }),
    ).rejects.toThrow('exit IP did not change');
  });

  it('restores the pending records of finished runs, but not of active runs', async () => {
    const { service, routes, activeRuns } = setup();
    routes.set('tablet', 'gw-de');
    await switchRoute(service, 'run-1', 'gw-nl');
    await service.setRunRoute({
      runId: 'run-2',
      deviceId: 'tablet',
      gateway: null,
    });
    activeRuns.add('run-2');

    await service.restorePending();

    expect(routes.get('phone')).toBeNull();
    expect(routes.get('tablet')).toBeNull();
  });

  it('keeps a record for a later retry when the restore fails transiently', async () => {
    const { service, routes, busy } = setup();
    await switchRoute(service, 'run-1', 'gw-nl');
    service.timing.busyTimeoutMs = 0;
    busy(1);

    await expect(service.restoreRun('run-1')).resolves.toBe(false);
    expect(routes.get('phone')).toBe('gw-nl');

    await service.restorePending();
    expect(routes.get('phone')).toBeNull();
    service.onModuleDestroy();
  });

  it('gives up on a record whose previous gateway was deleted', async () => {
    const { service, routes, gateways, repository } = setup();
    routes.set('phone', 'gw-de');
    await switchRoute(service, 'run-1', 'gw-nl');
    gateways.delete('gw-de');

    await expect(service.restoreRun('run-1')).resolves.toBe(true);

    expect(routes.get('phone')).toBe('gw-nl');
    await expect(repository.listUnapplied()).resolves.toEqual([]);
  });

  it('reports a failed restore instead of throwing and retries it later', async () => {
    const { service, repository } = setup();
    jest
      .spyOn(repository, 'listUnapplied')
      .mockRejectedValueOnce(new Error('database is locked'));

    await expect(service.restoreRun('run-1')).resolves.toBe(false);
    service.onModuleDestroy();
  });

  it('refuses a switch with a retryable conflict while a finished run’s route cannot be restored yet', async () => {
    const { service, busy } = setup();
    await switchRoute(service, 'run-1', 'gw-nl');
    service.timing.busyTimeoutMs = 0;
    busy(1);

    const refusal = await switchRoute(service, 'run-2', 'gw-de').catch(
      (error: unknown) => error,
    );

    expect(refusal).toBeInstanceOf(ConflictException);
    expect((refusal as ConflictException).getResponse()).toMatchObject({
      code: 'conflict',
      retryable: true,
    });
    service.onModuleDestroy();
  });

  it('tells the gateway module which devices pending restores route back through a gateway', async () => {
    const { service, routes, pendingRestores, unregisterPendingRestores } =
      setup();
    routes.set('phone', 'gw-de');
    routes.set('tablet', null);
    await switchRoute(service, 'run-1', 'gw-nl');
    await service.setRunRoute({
      runId: 'run-1',
      deviceId: 'tablet',
      gateway: 'gw-nl',
    });

    await expect(pendingRestores('gw-de')).resolves.toEqual(['phone']);
    await expect(pendingRestores('gw-nl')).resolves.toEqual([]);
    await expect(pendingRestores()).resolves.toEqual(['phone']);

    service.onModuleDestroy();
    expect(unregisterPendingRestores).toHaveBeenCalled();
  });

  describe('preparation', () => {
    const definition = (gateway: unknown): AutomationDefinition =>
      ({
        apiVersion: 'rebroid.io/automation/v3',
        kind: 'Workflow',
        metadata: { name: 'Switch' },
        spec: {
          steps: [
            {
              id: 'route',
              uses: 'android.network.setEgressGateway',
              with: { gateway },
            },
          ],
        },
      }) as AutomationDefinition;

    it('accepts existing gateways and Direct', async () => {
      const { service } = setup();
      await expect(
        service.assertRunRoutesAvailable(definition('Netherlands')),
      ).resolves.toBeUndefined();
      await expect(
        service.assertRunRoutesAvailable(definition(null)),
      ).resolves.toBeUndefined();
    });

    it('refuses a deleted gateway, also through a workflow input', async () => {
      const { service } = setup();
      await expect(
        service.assertRunRoutesAvailable(definition('Atlantis')),
      ).rejects.toThrow('Egress gateway "Atlantis" does not exist.');
      await expect(
        service.assertRunRoutesAvailable(definition({ $input: 'country' }), {
          country: 'Atlantis',
        }),
      ).rejects.toThrow('Egress gateway "Atlantis" does not exist.');
    });

    it('finds the gateway of a workflow stored in format v2', async () => {
      const { service } = setup();
      const stored = readStoredAutomationDefinition(
        JSON.stringify({
          apiVersion: 'rebroid.io/automation/v2',
          kind: 'AndroidAutomation',
          metadata: { name: 'Switch' },
          spec: {
            steps: [
              {
                id: 'route',
                uses: 'container.network.setEgressGateway',
                with: { gateway: 'Atlantis' },
              },
            ],
          },
        }),
      );
      await expect(service.assertRunRoutesAvailable(stored)).rejects.toThrow(
        'Egress gateway "Atlantis" does not exist.',
      );
    });

    it('refuses a gateway while egress gateways are off', async () => {
      const { service, enabled } = setup();
      enabled.delete('feature.egress-gateways');
      await expect(
        service.assertRunRoutesAvailable(definition('Netherlands')),
      ).rejects.toThrow('feature.egress-gateways is off.');
      await expect(
        service.assertRunRoutesAvailable(definition(null)),
      ).resolves.toBeUndefined();
    });
  });
});
