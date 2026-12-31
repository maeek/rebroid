import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
import { Logger } from '@nestjs/common';
import {
  type RemoteDesktops,
  remoteDesktopSchema,
} from '@rebroid/core/contracts/remote-desktops';
import {
  callers,
  openRemoteDesktopWorld,
  type RemoteDesktopWorld,
} from '../testing/remote-desktop-world';

let world: RemoteDesktopWorld;

beforeAll(() => Logger.overrideLogger(false));
beforeEach(async () => {
  world = await openRemoteDesktopWorld();
});
afterEach(() => world.close());

const request = {
  name: 'Office',
  protocol: 'rdp',
  host: '10.0.0.2',
  port: 3389,
};
const missing = 'a0000000-0000-4000-8000-0000000000ff';
const names = async (caller?: Record<string, string>) =>
  (await world.ask('GET', '', undefined, caller))
    .json<RemoteDesktops>()
    .remoteDesktops.map(({ name }) => name);

it('saves, shows, changes and deletes one, and connects to nothing', async () => {
  const created = await world.ask('POST', '', request);
  expect(created.statusCode).toBe(201);
  const saved = remoteDesktopSchema.parse(created.json());
  expect(created.json()).toEqual({
    ...request,
    color: null,
    id: expect.any(String),
    ownerUserId: 'alice',
    username: '',
    options: {
      command: '',
      viewOnly: false,
      exclusive: false,
      keyboardLayout: null,
      effects: 'standard',
    },
    signInId: null,
    identity: { pinned: null, offered: null },
    lastOpenedAt: null,
    createdAt: expect.any(String),
    updatedAt: saved.createdAt,
  });
  expect((await world.ask('GET', `/${saved.id}`)).json()).toEqual(saved);
  expect((await world.ask('GET', '')).json()).toEqual({
    remoteDesktops: [saved],
    available: true,
  });

  const changed = await world.ask('PUT', `/${saved.id}`, {
    ...request,
    name: 'Home',
    port: 3390,
  });
  expect(changed.statusCode).toBe(200);
  expect(changed.json()).toMatchObject({ name: 'Home', port: 3390 });

  expect((await world.ask('DELETE', `/${saved.id}`)).statusCode).toBe(204);
  expect((await world.ask('GET', `/${saved.id}`)).statusCode).toBe(404);
  expect(world.relay.dialled).toEqual([]);
});

it('keeps the chosen color until it is changed', async () => {
  const { id } = remoteDesktopSchema.parse(
    (await world.ask('POST', '', { ...request, color: 'violet' })).json(),
  );
  const put = async (changes: object) =>
    remoteDesktopSchema.parse(
      (await world.ask('PUT', `/${id}`, { ...request, ...changes })).json(),
    ).color;
  expect(await put({ name: 'Home' })).toBe('violet');
  expect(await put({ color: 'amber' })).toBe('amber');
  expect(await put({ color: null })).toBeNull();
  expect((await world.ask('GET', `/${id}`)).json()).toMatchObject({
    color: null,
  });
});

it.each([
  ['another protocol', { protocol: 'telnet' }],
  ['a color that is not offered', { color: 'navy' }],
  ['a URL', { host: 'https://pc.test' }],
  ['a port outside the range', { port: 65_536 }],
  ['an owner', { ownerUserId: 'bob' }],
])('refuses %s', async (_what, changes) => {
  const response = await world.ask('POST', '', { ...request, ...changes });
  expect(response.statusCode).toBe(400);
});

it.each([
  ['no caller', {}],
  [
    'an unknown scope',
    {
      'x-rebroid-remote-desktop-caller': 'alice',
      'x-rebroid-remote-desktop-scope': 'everything',
    },
  ],
])('answers 400 with %s', async (_what, headers) => {
  expect((await world.ask('GET', '', undefined, headers)).statusCode).toBe(400);
});

it('hides what belongs to somebody else, except from an administrator', async () => {
  const { id } = await world.save({ name: 'Of alice' });
  await world.save({ name: 'Of bob' }, callers.bob);
  expect(await names(callers.alice)).toEqual(['Of alice']);
  // Both may be from the same millisecond, which leaves their order open.
  expect((await names(callers.admin)).sort()).toEqual(['Of alice', 'Of bob']);

  const attempts = [
    ['GET', `/${id}`, undefined],
    ['PUT', `/${id}`, request],
    ['DELETE', `/${id}`, undefined],
    ['PUT', `/${id}/identity`, { fingerprint: 'a'.repeat(64) }],
    [
      'POST',
      `/${id}/sessions`,
      { accountSessionId: '11111111-1111-4111-8111-111111111111' },
    ],
  ] as const;
  for (const [method, path, payload] of attempts) {
    const foreign = await world.ask(method, path, payload, callers.bob);
    expect(foreign.statusCode).toBe(404);
    // As if there were none.
    const unknown = await world.ask(
      method,
      path.replace(id, missing),
      payload,
      callers.bob,
    );
    expect(unknown.json()).toEqual(foreign.json());
  }
  expect((await world.read(id)).name).toBe('Of alice');

  expect((await world.mint(id, callers.admin)).statusCode).toBe(201);
  const changed = await world.ask('PUT', `/${id}`, request, callers.admin);
  expect(changed.json()).toMatchObject({
    ownerUserId: 'alice',
    name: 'Office',
  });
  const removed = await world.ask('DELETE', `/${id}`, undefined, callers.admin);
  expect(removed.statusCode).toBe(204);
});

it('saves at most 50 for each account, also when they are asked for at once', async () => {
  const answers = await Promise.all(
    Array.from({ length: 52 }, () => world.ask('POST', '', request)),
  );
  const refused = answers.filter(({ statusCode }) => statusCode !== 201);
  expect(
    refused.map((answer) => [
      answer.statusCode,
      answer.json<{ code: string }>().code,
    ]),
  ).toEqual([
    [409, 'remote_desktop_limit_reached'],
    [409, 'remote_desktop_limit_reached'],
  ]);
  expect(await names()).toHaveLength(50);
  await expect(world.save({}, callers.bob)).resolves.toBeDefined();
});

it('still lists them without the relay', async () => {
  await world.save();
  world.relay.installed = false;
  expect((await world.ask('GET', '')).json()).toMatchObject({
    remoteDesktops: [{ name: 'Server' }],
    available: false,
  });
});

it('trusts no certificate that was not offered', async () => {
  const { id } = await world.save();
  const response = await world.ask('PUT', `/${id}/identity`, {
    fingerprint: 'a'.repeat(64),
  });
  expect(response.statusCode).toBe(409);
  expect(response.json()).toMatchObject({
    code: 'remote_identity_not_offered',
  });
  expect((await world.read(id)).identity.pinned).toBeNull();
});

describe('while the feature is off', () => {
  it('serves nothing to people', async () => {
    const { id } = await world.save();
    world.features.turnOff();
    for (const response of [
      await world.ask('GET', ''),
      await world.ask('POST', '', request),
      await world.mint(id),
    ]) {
      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({ code: 'feature_disabled' });
    }
  });

  it('still deletes what deleted accounts leave, and revokes', async () => {
    await world.save();
    await world.save();
    const kept = await world.save({}, callers.bob);
    world.features.turnOff();

    const owners = { ownerUserIds: ['alice'] };
    const removed = await world.ask('POST', '/owners/delete', owners, {});
    expect(removed.statusCode).toBe(200);
    expect(removed.json()).toEqual({ removed: 2 });
    // A web job that is repeated.
    expect(
      (await world.ask('POST', '/owners/delete', owners, {})).json(),
    ).toEqual({ removed: 0 });
    const revoked = await world.ask('POST', '/sessions/revoke', owners, {});
    expect(revoked.json()).toEqual({ revoked: 0 });

    world.features.enabled = true;
    const { remoteDesktops } = (
      await world.ask('GET', '', undefined, callers.admin)
    ).json<RemoteDesktops>();
    expect(remoteDesktops.map(({ id }) => id)).toEqual([kept.id]);
  });
});
