import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  vi,
  type Mock,
} from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { AlertTarget } from '@rebroid/core/contracts/alerts';
import { AddAlerts1800000038000 } from '../database/migrations/1800000038000-add-alerts';
import { AddAlertDestinationOpenToAll1800000049000 } from '../database/migrations/1800000049000-add-alert-destination-open-to-all';
import { SerializedSqliteDataSource } from '../database/serialized-sqlite-data-source';
import { AlertDestinationsService } from './alert-destinations.service';
import { AlertRulesService } from './alert-rules.service';
import { AlertsService } from './alerts.service';
import type {
  AlertCheck,
  AlertFinding,
  AlertSource,
} from './contracts/alert-sources.port';
import { AlertDeliveryService } from './delivery/alert-delivery.service';
import {
  AlertDestinationRow,
  AlertMessageRow,
  AlertRow,
  AlertRuleRow,
} from './persistence/alert.entities';
import { AlertDestinationsRepository } from './persistence/alert-destinations.repository';
import { AlertsRepository } from './persistence/alerts.repository';

vi.mock('../database/workflow-keyring', () => ({
  workflowEncryptionKeys: () => ['a'.repeat(64)],
}));

interface Received {
  path: string;
  authorization: string | undefined;
  body: Record<string, unknown>;
}

const full: AlertFinding = {
  kind: 'host.disk',
  hostId: 'local',
  hostName: null,
  target: '/dev/sda1',
  value: 93.4,
};
const failed: AlertFinding = {
  kind: 'container.failed',
  hostId: 'nas',
  hostName: 'nas',
  target: 'jellyfin',
  targetId: 'abc',
  reason: 'exited',
  value: 1,
};
const start = Date.parse('2026-12-29T12:00:00Z');
const minute = (count: number) => new Date(start + count * 60_000);

describe('Alerts', () => {
  let db: SerializedSqliteDataSource;
  let server: Server;
  let url: string;
  let status: number;
  let received: Received[];
  let check: Mock<() => Promise<AlertCheck>>;
  let alerts: AlertsService;
  let rules: AlertRulesService;
  let destinations: AlertDestinationsService;
  let delivery: AlertDeliveryService;
  const publish = vi.fn();

  const build = () => {
    const source: AlertSource = {
      kinds: ['host.disk', 'container.failed'],
      check: () => check(),
    };
    const rows = new AlertsRepository(
      db.getRepository(AlertRow),
      db.getRepository(AlertMessageRow),
    );
    const places = new AlertDestinationsRepository(
      db.getRepository(AlertDestinationRow),
    );
    rules = new AlertRulesService(db.getRepository(AlertRuleRow));
    delivery = new AlertDeliveryService(rows, places, { publish });
    destinations = new AlertDestinationsService(places, delivery);
    alerts = new AlertsService([source], { publish }, rows, rules, delivery);
  };

  const finds = (
    found: AlertFinding[],
    end: ReturnType<AlertCheck['endOf']> = null,
  ) => check.mockResolvedValue({ found, endOf: () => end });

  const look = async (now: Date) => {
    await alerts.look(now);
    await delivery.settled();
  };

  const add = (target: AlertTarget) =>
    destinations.create({ name: 'Phone', enabled: true, target });

  beforeEach(async () => {
    publish.mockReset();
    check = vi.fn();
    received = [];
    status = 200;
    server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        received.push({
          path: request.url ?? '',
          authorization: request.headers.authorization,
          body: JSON.parse(Buffer.concat(chunks).toString()) as Record<
            string,
            unknown
          >,
        });
        response.writeHead(status, { location: '/elsewhere' }).end('ok');
      });
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    db = await new SerializedSqliteDataSource({
      type: 'better-sqlite3',
      database: ':memory:',
      entities: [AlertRow, AlertRuleRow, AlertDestinationRow, AlertMessageRow],
    }).initialize();
    const runner = db.createQueryRunner();
    await new AddAlerts1800000038000().up(runner);
    await new AddAlertDestinationOpenToAll1800000049000().up(runner);
    await runner.release();
    build();
  });

  afterEach(async () => {
    await db.destroy();
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
  });

  it('keeps one alert open until it is fine again, over a restart too', async () => {
    finds([full]);
    await look(minute(0));
    build();
    await look(minute(1));
    const { open } = await alerts.open();
    expect(open).toMatchObject([
      { target: '/dev/sda1', limit: 90, startedAt: minute(0).toISOString() },
    ]);

    finds([]);
    await look(minute(2));
    expect((await alerts.open()).open).toHaveLength(1);

    finds([], 'recovered');
    await look(minute(3));
    await expect(alerts.list()).resolves.toMatchObject({
      open: [],
      ended: [{ endedAt: minute(3).toISOString() }],
    });
    expect(publish).toHaveBeenCalledTimes(2);

    finds([full]);
    await look(minute(4));
    expect((await alerts.open()).open).toHaveLength(1);
  });

  it('tells a destination of the start and the end, and never of what is gone', async () => {
    await add({ type: 'webhook', url: `${url}/hook`, authorization: 'Key 1' });
    finds([full]);
    await look(minute(0));
    await look(minute(1));
    finds([], 'recovered');
    await look(minute(2));
    expect(received).toMatchObject([
      {
        path: '/hook',
        authorization: 'Key 1',
        body: {
          text: 'Rebroid’s server: Disk /dev/sda1 is 93 % full',
          alerts: [{ event: 'started', alert: { kind: 'host.disk' } }],
        },
      },
      {
        body: { text: 'Rebroid’s server: Disk /dev/sda1 has room again' },
      },
    ]);

    finds([failed]);
    await look(minute(3));
    finds([], 'gone');
    await look(minute(4));
    expect(received).toHaveLength(3);
  });

  it('sends what happens at once as one message', async () => {
    await add({ type: 'ntfy', server: url, topic: 'home', token: 'tk' });
    finds([full, failed]);
    await look(minute(0));
    expect(received).toMatchObject([
      {
        path: '/',
        authorization: 'Bearer tk',
        body: { topic: 'home', title: '2 changes in Rebroid', priority: 4 },
      },
    ]);
    expect(received[0].body.message).toContain(
      'nas: Container jellyfin stopped with exit code 1',
    );
  });

  it('tries again later and gives up in the end', async () => {
    const { id } = await add({ type: 'webhook', url, authorization: '' });
    status = 500;
    finds([full]);
    await look(minute(0));
    await look(minute(0.5));
    expect(received).toHaveLength(1);
    await expect(destinations.list()).resolves.toMatchObject({
      destinations: [
        { id, lastSentAt: null, problem: { code: 'refused', status: 500 } },
      ],
    });
    build();
    for (const at of [1, 6, 21, 81, 321, 2_000]) await look(minute(at));
    expect(received).toHaveLength(6);
    expect(await db.getRepository(AlertMessageRow).count()).toBe(0);
  });

  it('does not follow a redirect with the message and its token', async () => {
    const { id } = await add({ type: 'webhook', url, authorization: 'Key 1' });
    status = 307;
    await expect(destinations.test(id)).resolves.toMatchObject({
      problem: { code: 'refused', status: 307 },
    });
    expect(received).toHaveLength(1);
  });

  it('ends the alerts of a rule that is turned off without a word', async () => {
    await add({ type: 'webhook', url, authorization: '' });
    finds([full]);
    await look(minute(0));
    await rules.save({
      rules: [{ kind: 'host.disk', enabled: false, limit: 90, minutes: null }],
    });
    await look(minute(1));
    expect((await alerts.list()).ended).toHaveLength(1);
    expect(received).toHaveLength(1);
  });

  it('keeps its alerts when a source fails', async () => {
    finds([full]);
    await look(minute(0));
    check.mockRejectedValue(new Error('broken'));
    await look(minute(1));
    expect((await alerts.open()).open).toHaveLength(1);
  });

  it('never answers or stores an address in the clear', async () => {
    const saved = await add({
      type: 'webhook',
      url: `${url}/secret-path`,
      authorization: 'secret-key',
    });
    expect(saved).toMatchObject({ type: 'webhook', server: '127.0.0.1' });
    const rows: unknown = await db.query('SELECT * FROM alert_destinations');
    expect(JSON.stringify([saved, rows])).not.toMatch(/secret/);

    // Without a target the saved one stays.
    await destinations.update(saved.id, { name: 'Other', enabled: false });
    await destinations.test(saved.id);
    expect(received).toMatchObject([{ path: '/secret-path' }]);
  });

  it('takes messages of other accounts only where an administrator allows them', async () => {
    const { id, openToAll } = await add({
      type: 'webhook',
      url,
      authorization: '',
    });
    expect(openToAll).toBe(false);
    const text = 'The workflow failed: no space';
    const send = (administrator: boolean) =>
      destinations.send(id, { administrator, title: 'Backup', text });
    await expect(send(false)).rejects.toMatchObject({ status: 404 });
    await expect(send(true)).resolves.toMatchObject({ problem: null });

    await destinations.update(id, {
      name: 'Phone',
      enabled: true,
      openToAll: true,
    });
    await send(false);
    // Turned off by somebody who does not know of the setting.
    await destinations.update(id, { name: 'Phone', enabled: false });
    await expect(destinations.list()).resolves.toMatchObject({
      destinations: [{ openToAll: true }],
    });
    await expect(send(false)).rejects.toMatchObject({ status: 409 });
    const message = { event: 'message', text: `Backup\n${text}`, alerts: [] };
    expect(received.map(({ body }) => body)).toEqual([message, message]);
  });

  it('drops what was still to be sent with its destination', async () => {
    const { id } = await add({ type: 'webhook', url, authorization: '' });
    status = 500;
    finds([full]);
    await look(minute(0));
    await destinations.remove(id);
    expect(await db.getRepository(AlertMessageRow).count()).toBe(0);
    await expect(destinations.remove(id)).rejects.toMatchObject({
      status: 404,
    });
  });
});
