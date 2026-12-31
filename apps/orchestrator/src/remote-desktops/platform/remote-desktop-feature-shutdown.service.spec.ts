import { it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
import { Logger } from '@nestjs/common';
import {
  FakeSshServer,
  passwordOnly,
  testHostKey,
} from '../../console-sessions/ssh/testing/fake-ssh-server';
import {
  openRemoteDesktopWorld,
  type RemoteDesktopWorld,
} from '../testing/remote-desktop-world';

let world: RemoteDesktopWorld;

beforeAll(() => Logger.overrideLogger(false));
beforeEach(async () => {
  world = await openRemoteDesktopWorld();
});
afterEach(() => world.close());

it('registers for its own feature', () => {
  expect(world.features.registerShutdownHandler).toHaveBeenCalledWith(
    expect.objectContaining({ feature: 'feature.remote-desktops' }),
  );
});

it('counts and ends the open sessions, and keeps what people saved', async () => {
  const server = new FakeSshServer([testHostKey()], passwordOnly('secret'));
  world.relay.computers.set('pc.test:22', () => server.connect());
  const { id } = await world.save();
  const viewer = await world.open(id);
  await viewer.signIn();
  await viewer.hears('ready');
  // Nobody opened this one yet.
  await world.mint(id);
  expect(await world.shutdown.impact()).toEqual([
    { kind: 'remote-desktop-session', count: 1 },
  ]);

  world.features.turnOff();
  await world.shutdown.teardown(2);

  await expect(viewer.closed).resolves.toEqual({
    code: 1008,
    reason: 'revoked',
  });
  expect(await world.shutdown.impact()).toEqual([
    { kind: 'remote-desktop-session', count: 0 },
  ]);
  expect(server.connections[0].destroyed).toBe(true);
  // It runs again after a restart.
  await world.shutdown.teardown(2);
  world.features.enabled = true;
  expect((await world.read(id)).name).toBe('Server');
});
