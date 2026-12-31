import { describe, it, expect } from 'vitest';
import type { OperationSpec } from '@rebroid/agent-protocol';
import { z } from 'zod';
import { fakeEnginePorts } from '../testing/fake-engine-ports';
import { fakeId } from '../testing/fake-engine-state';
import { engineOperations } from './engine-operations';
import { buildPorts, hostIdOf, portMethodOf, wireNameOf } from './port-methods';

const hostId = 'local';
const db = { hostId, id: fakeId('db') };
const nginx = { hostId, id: `sha256:${fakeId('nginx:1')}` };
const lab = { hostId, id: fakeId('network lab') };
const force = { force: true };

const changes = {
  env: { set: { TZ: 'UTC' }, remove: ['OLD'] },
  ports: [
    { containerPort: 5432, protocol: 'tcp', hostIp: null, hostPort: 25432 },
  ],
  mounts: [
    { type: 'volume', source: 'data', target: '/data', readOnly: false },
  ],
  limits: { memoryBytes: 64 * 1024 * 1024, nanoCpus: null },
  restartPolicy: { name: 'on-failure', maximumRetries: 3 },
};

const samples: {
  [Port in keyof typeof engineOperations]: Record<
    keyof (typeof engineOperations)[Port],
    unknown[]
  >;
} = {
  containers: {
    list: [hostId],
    inspect: [db],
    summary: [db],
    changeTarget: [db],
    stats: [db],
    usage: [hostId],
    processes: [db],
    openLogs: [db, { tail: 100, sinceSeconds: 60 }],
    start: [db],
    stop: [db],
    restart: [db],
    kill: [db],
    pause: [db],
    unpause: [db],
    rename: [db, 'shop'],
    remove: [db, force],
    startUpdate: [db],
    updateProgress: [{ hostId, id: '6b3f0d2a-4c1e-4f7a-9a51-0c2d7e1f8a01' }],
    settings: [db],
    startEdit: [db, { changes, acceptNewImage: false }],
    copy: [db, { name: 'db-2', start: true, changes, acceptNewImage: false }],
  },
  images: {
    list: [hostId],
    inspect: [nginx],
    registryDigest: [hostId, 'ghcr.io/acme/tool:1.2'],
    remove: [nginx, force],
    startPull: [hostId, 'ghcr.io/acme/tool:1.2'],
    pullProgress: [{ hostId, id: '6b3f0d2a-4c1e-4f7a-9a51-0c2d7e1f8a01' }],
  },
  networks: {
    list: [hostId],
    inspect: [lab],
    remove: [{ hostId, id: 'empty' }],
    detach: [lab, db.id],
    connect: [
      { hostId, id: 'empty' },
      db.id,
      { ipv4Address: '172.20.0.9', ipv6Address: null, aliases: ['store'] },
    ],
  },
  volumes: {
    list: [hostId],
    inspect: [{ hostId, id: 'data' }],
    remove: [{ hostId, id: 'old' }],
  },
  system: { info: [hostId] },
};

const table = Object.entries(engineOperations).flatMap(([port, methods]) =>
  Object.entries(methods).map(([method, spec]) => ({
    port,
    method,
    name: wireNameOf(port, method),
    spec: spec as OperationSpec,
    args: (samples as Record<string, Record<string, unknown[]>>)[port][method],
  })),
);

const inputOf = ({ args }: OperationSpec) =>
  z.tuple(args as unknown as [z.ZodType, ...z.ZodType[]]);
const accepts = (spec: OperationSpec, args: unknown[]) =>
  inputOf(spec).safeParse(args).success;

const { containers, images, networks, volumes } = engineOperations;

describe.each(table)('$name', ({ port, method, spec, args }) => {
  it('takes its arguments as they are', () => {
    expect(inputOf(spec).parse(args)).toStrictEqual(args);
  });

  it('refuses arguments of a wrong type and properties it does not know', () => {
    args.forEach((arg, index) => {
      const withArg = (value: unknown) =>
        args.map((old, position) => (position === index ? value : old));
      for (const wrong of [undefined, null, 1, [], {}])
        expect(accepts(spec, withArg(wrong))).toBe(false);
      if (typeof arg === 'object')
        expect(accepts(spec, withArg({ ...arg, unknown: 1 }))).toBe(false);
    });
  });

  it('returns what the port answers unchanged', async () => {
    if (!('result' in spec)) return;
    const { ports, state } = fakeEnginePorts();
    if (method === 'pullProgress') {
      const { id } = await ports.images.startPull(hostId, 'redis:8');
      args = [{ hostId, id }];
    }
    if (method === 'updateProgress') {
      const { id } = await ports.containers.startUpdate(db);
      args = [{ hostId, id }];
    }
    const answer = await portMethodOf(ports, port, method)(...args);
    expect(spec.result.parse(answer)).toStrictEqual(answer);
    expect(state.containers.length).toBeGreaterThan(0);
  });
});

it('changes with 90 seconds, reads with 30, and streams only logs', () => {
  const names = (kind: OperationSpec['kind'], deadlineMs: number) =>
    table
      .filter(
        ({ spec }) =>
          spec.kind === kind &&
          'deadlineMs' in spec &&
          spec.deadlineMs === deadlineMs,
      )
      .map(({ name }) => name);
  const changes = names('change', 90_000);
  expect(changes).toEqual([
    'engine.containers.start',
    'engine.containers.stop',
    'engine.containers.restart',
    'engine.containers.kill',
    'engine.containers.pause',
    'engine.containers.unpause',
    'engine.containers.rename',
    'engine.containers.remove',
    'engine.containers.startUpdate',
    'engine.containers.startEdit',
    'engine.containers.copy',
    'engine.images.remove',
    'engine.images.startPull',
    'engine.networks.remove',
    'engine.networks.detach',
    'engine.networks.connect',
    'engine.volumes.remove',
  ]);
  expect(names('duplex', 30_000)).toEqual(['engine.containers.openLogs']);
  expect(names('read', 30_000)).toHaveLength(table.length - changes.length - 1);
});

const plainConnection = { ipv4Address: null, ipv6Address: null, aliases: [] };

describe('what may become part of a request path', () => {
  const takes = {
    container: (id: string) =>
      accepts(containers.inspect, [{ hostId, id }]) &&
      accepts(containers.openLogs, [
        { hostId, id },
        { tail: 1, sinceSeconds: null },
      ]) &&
      accepts(containers.remove, [{ hostId, id }, force]) &&
      accepts(containers.startUpdate, [{ hostId, id }]) &&
      accepts(containers.settings, [{ hostId, id }]) &&
      accepts(containers.startEdit, [
        { hostId, id },
        { changes: {}, acceptNewImage: false },
      ]) &&
      accepts(networks.detach, [lab, id]) &&
      accepts(networks.connect, [{ hostId, id }, id, plainConnection]) &&
      accepts(networks.remove, [{ hostId, id }]) &&
      accepts(volumes.remove, [{ hostId, id }]),
    image: (id: string) =>
      accepts(images.inspect, [{ hostId, id }]) &&
      accepts(images.remove, [{ hostId, id }, force]) &&
      accepts(images.registryDigest, [hostId, id]) &&
      accepts(images.startPull, [hostId, id]),
  };
  /** Accepted by any of the operations above. */
  const anyTakes = (id: string) =>
    table.some(({ spec, args }) =>
      args.some(
        (arg, index) =>
          !(index === 0 && typeof arg === 'string') &&
          accepts(
            spec,
            args.map((old, position) => {
              if (position !== index) return old;
              return typeof old === 'string' ? id : { ...(old as object), id };
            }),
          ),
      ),
    );

  it.each([
    '',
    '.',
    '..',
    '../containers/db',
    'db/../../info',
    'db/..',
    '/db',
    '%2e%2e%2finfo',
    'db%2e',
    'db%2Fjson',
    'db?force=1',
    'db#',
    'db json',
    'db\n',
    'db\\..',
    '-db',
    'dbé',
  ])('refuses %j everywhere', (id) => {
    expect(anyTakes(id)).toBe(false);
  });

  it('takes ids and names, and slashes only for images', () => {
    for (const id of ['db', 'a.b_c-1', '9', db.id, 'x'.repeat(255)])
      expect(takes.container(id)).toBe(true);
    for (const id of ['a/b', 'a:b', 'a@b', 'x'.repeat(256)])
      expect(takes.container(id)).toBe(false);
    for (const id of [
      nginx.id,
      'nginx',
      'localhost:5000/team/tool:1.0-rc_1',
      `ghcr.io/acme/tool@${nginx.id}`,
      'x'.repeat(512),
    ])
      expect(takes.image(id)).toBe(true);
    for (const id of ['a/../b', 'a..b', 'x'.repeat(513)])
      expect(takes.image(id)).toBe(false);
  });
});

it('bounds what a log request may ask for', () => {
  const takes = (tail: unknown, sinceSeconds: unknown) =>
    accepts(containers.openLogs, [db, { tail, sinceSeconds }]);
  expect(takes(1, 1)).toBe(true);
  expect(takes(10_000, 31_536_000)).toBe(true);
  expect(takes(1, null)).toBe(true);
  for (const tail of [0, -1, 1.5, 10_001, '1', null])
    expect(takes(tail, null)).toBe(false);
  for (const since of [0, 1.5, 31_536_001, '1', undefined])
    expect(takes(1, since)).toBe(false);
});

it('takes only whole addresses and names for a connection', () => {
  const takes = (connection: object) =>
    accepts(networks.connect, [
      lab,
      db.id,
      { ...plainConnection, ...connection },
    ]);
  expect(takes({ ipv6Address: 'fd00::9', aliases: ['db.internal'] })).toBe(
    true,
  );
  for (const wrong of [
    { ipv4Address: '' },
    { ipv4Address: 'fd00::9' },
    { ipv4Address: '172.20.0.9/16' },
    { ipv6Address: '172.20.0.9' },
    { ipv6Address: 'fd00::9%eth0' },
    { aliases: ['a b'] },
    { aliases: ['../db'] },
    { aliases: Array(33).fill('db') },
  ])
    expect(takes(wrong)).toBe(false);
});

describe('what an edit and a copy may ask for', () => {
  const takes = (asked: object) => {
    const edit = accepts(containers.startEdit, [
      db,
      { changes: asked, acceptNewImage: false },
    ]);
    const copy = accepts(containers.copy, [
      db,
      { name: 'db-2', start: false, changes: asked, acceptNewImage: false },
    ]);
    expect(copy).toBe(edit);
    return edit;
  };

  it('takes nothing but the settings of the form', () => {
    expect(takes(changes)).toBe(true);
    for (const wrong of [
      { privileged: true },
      { hostConfig: { Binds: ['/:/host'] } },
      { env: { ...changes.env, file: '/etc/passwd' } },
      { ports: [{ ...changes.ports[0], name: 'x' }] },
      { mounts: [{ ...changes.mounts[0], options: 'Z' }] },
    ])
      expect(takes(wrong)).toBe(false);
  });

  it.each(['../info', 'a/b', 'a:b', '..', 'a?b', '', '-a'])(
    'takes no volume or copy called %j',
    (name) => {
      const [mount] = changes.mounts;
      expect(takes({ mounts: [{ ...mount, source: name }] })).toBe(false);
      expect(
        accepts(containers.copy, [
          db,
          { name, start: false, changes: {}, acceptNewImage: false },
        ]),
      ).toBe(false);
    },
  );
});

it('drops what a newer agent adds to a result', () => {
  const pull = { id: 'p1', image: 'redis:8', phase: 'queued', message: null };
  expect(images.pullProgress.result.parse({ ...pull, layers: 3 })).toEqual(
    pull,
  );
  expect(
    images.pullProgress.result.safeParse({ ...pull, phase: 'paused' }).success,
  ).toBe(false);
});

it('builds every port method from the table and finds its host', async () => {
  const ports = buildPorts(
    (port, method) =>
      async (...args) =>
        `${wireNameOf(port, method)} on ${hostIdOf(args[0])}`,
  );
  await expect(ports.containers.list('h1')).resolves.toBe(
    'engine.containers.list on h1',
  );
  await expect(ports.volumes.remove({ hostId: 'h2', id: 'old' })).resolves.toBe(
    'engine.volumes.remove on h2',
  );
});
