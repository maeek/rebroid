import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
import { Logger } from '@nestjs/common';
import { type RemoteDesktops } from '@rebroid/core/contracts/remote-desktops';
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
