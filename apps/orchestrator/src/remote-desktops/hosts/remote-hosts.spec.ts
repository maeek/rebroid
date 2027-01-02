import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Logger } from '@nestjs/common';
import {
  AgentLinkError,
  OperationFailedError,
  type WireError,
} from '@rebroid/agent-protocol';
import type {
  RemoteDesktopAttempts,
  RemoteDesktopCheck,
  RemoteDesktopHosts,
} from '@rebroid/core/contracts/remote-desktops';
import {
  FakeSshServer,
  passwordOnly,
  testHostKey,
} from '../../console-sessions/ssh/testing/fake-ssh-server';
import { useTestKeyring } from '../../saved-sign-ins/testing/sign-in-keyring';
import { openZones } from '../../zones/testing/open-zones';
import {
  agentIds,
  callers,
  openRemoteDesktopWorld,
  type RemoteDesktopWorld,
} from '../testing/remote-desktop-world';

const { lab, closed } = agentIds;
const hostKey = testHostKey();

let world: RemoteDesktopWorld;

beforeEach(async () => {
  world = await openRemoteDesktopWorld();
  Logger.overrideLogger(false);
});
afterEach(() => world.close());

const codeOf = async (response: ReturnType<RemoteDesktopWorld['ask']>) => {
  const answer = await response;
  return [answer.statusCode, answer.json<{ code?: string }>().code];
};
const hostsOf = async (caller = callers.alice) =>
  (
    await world.ask('GET', '/hosts', undefined, caller)
  ).json<RemoteDesktopHosts>().hosts;
const refusal = (fields: Omit<WireError, 'message'>) =>
  new OperationFailedError({
    type: 'RemoteTargetError',
    message: 'Nothing.',
    problem: null,
    ...fields,
  } as WireError);

/** An SSH server on the network of an agent. */
const serveOnAgent = () => {
  const server = new FakeSshServer([hostKey], passwordOnly('secret'));
  world.agents.open.mockImplementation(async () => server.connect());
  return server;
};

describe('where remote desktops connect from', () => {
  it('is this server and the agents that an administrator opened', async () => {
    expect(await hostsOf()).toEqual([
      { id: 'local', name: null, state: 'ready' },
      { id: lab, name: 'Lab', state: 'away' },
    ]);
    world.agents.connect(lab);
    expect((await hostsOf())[1].state).toBe('ready');
    world.agents.services = ['libvirt'];
    world.agents.connect(lab);
    expect((await hostsOf())[1].state).toBe('outdated');
    world.agents.allow(lab, false);
    world.relay.installed = false;
    expect(await hostsOf()).toEqual([]);
  });

  it('is an agent only for who has a zone with it', async () => {
    await world.close();
    world = await openRemoteDesktopWorld(openZones([lab]));
    world.agents.connect(lab);
    expect((await hostsOf()).map(({ id }) => id)).toEqual(['local']);
    expect(await hostsOf(callers.admin)).toHaveLength(2);

    const input = { name: 'PC', protocol: 'ssh', host: 'pc.test', port: 22 };
    expect(
      await codeOf(world.ask('POST', '', { ...input, hostId: lab })),
    ).toEqual([403, 'agent_not_allowed']);

    // One from when the account had the zone stays, and opens nothing.
    const { id } = await world.save({ hostId: lab }, callers.admin);
    expect((await world.mint(id, callers.admin)).statusCode).toBe(201);
    const own = await world.save();
    const moved = { ...input, hostId: lab };
    expect(await codeOf(world.ask('PUT', `/${own.id}`, moved))).toEqual([
      403,
      'agent_not_allowed',
    ]);
  });

  it('cannot be an agent where it is off, or a host that is gone', async () => {
    const input = { name: 'PC', protocol: 'ssh', host: 'pc.test', port: 22 };
    for (const hostId of [closed, '6b3f0d2a-4c1e-4f7a-9a51-0c2d7e1f8a09'])
      expect(await codeOf(world.ask('POST', '', { ...input, hostId }))).toEqual(
        [503, 'remote_desktop_agent_unavailable'],
      );
  });
});

describe('a remote desktop behind an agent', () => {
  useTestKeyring();

  it('is reached through the agent, and never from this server', async () => {
    serveOnAgent();
    world.agents.connect(lab);
    const { id, connectsFrom } = await world.save({ hostId: lab });
    expect(connectsFrom).toEqual({
      hostId: lab,
      name: 'Lab',
      state: 'ready',
    });
    const viewer = await world.open(id);
    await viewer.signIn();
    await viewer.hears('ready');
    expect(world.agents.open).toHaveBeenCalledWith(
      'remote.connect',
      [lab, 'pc.test', 22],
      expect.anything(),
    );
    expect(world.relay.dialled).toEqual([]);

    // Turning it off for the agent takes the way back that is open.
    world.agents.allow(lab, false);
    expect(await viewer.closed).toMatchObject({ reason: 'revoked' });
    expect(await codeOf(world.mint(id))).toEqual([
      503,
      'remote_desktop_agent_unavailable',
    ]);
  });

  it('says that the agent is away', async () => {
    const { id } = await world.save({ hostId: lab });
    world.agents.disconnect(lab);
    expect((await world.read(id)).connectsFrom.state).toBe('away');
    for (const path of ['sessions', 'check'])
      expect(
        await codeOf(
          world.ask('POST', `/${id}/${path}`, {
            accountSessionId: '11111111-1111-4111-8111-111111111111',
          }),
        ),
      ).toEqual([503, 'remote_desktop_agent_unavailable']);
    expect(world.relay.dialled).toEqual([]);
  });

  it('is another computer than the one at the same address here', async () => {
    const server = serveOnAgent();
    world.relay.computers.set('pc.test:22', () => server.connect());
    world.agents.connect(lab);
    const { id: signInId } = await world.signIns.create('alice', {
      name: 'Mine',
      username: 'ada',
      domain: '',
      secret: { type: 'password', password: 'secret' },
    });
    const { id } = await world.save({ signInId });
    const viewer = await world.open(id);
    await viewer.hears('ready');
    const before = await world.read(id, callers.alice);
    expect(before.identity.pinned).not.toBeNull();

    const input = { name: 'PC', protocol: 'ssh', host: 'pc.test', port: 22 };
    // Left out, the host stays, and with it the trust.
    await world.ask('PUT', `/${id}`, { ...input, signInId });
    expect((await world.read(id)).identity).toEqual(before.identity);

    await world.ask('PUT', `/${id}`, { ...input, hostId: lab });
    expect(await viewer.closed).toMatchObject({ reason: 'revoked' });
    const after = await world.read(id, callers.alice);
    expect(after.identity).toEqual({ pinned: null, offered: null });
    expect(after.signInId).toBeNull();
    // The password is not sent to whoever has the address there.
    const other = await world.open(id);
    await other.hears('sign-in-needed');
  });

  it.each([
    ['remote_own_address', refusal(codes('target_refused', 'own_address'))],
    ['remote_no_route', refusal(codes('target_unreachable', 'no_route'))],
    ['remote_target_unreachable', refusal(codes('target_unreachable'))],
    ['remote_target_unreachable', refusal({ type: 'SomethingElse' })],
    ['agent_unavailable', refusal(codes('not_on_host_network'))],
    ['agent_unavailable', new AgentLinkError('lost')],
  ])('tells why it was not reached: %s', async (reason, error) => {
    world.agents.open.mockRejectedValue(error);
    world.agents.connect(lab);
    const { id } = await world.save({ hostId: lab });
    const check = (
      await world.ask('POST', `/${id}/check`)
    ).json<RemoteDesktopCheck>();
    expect(check.problem).toBe(reason);
    const viewer = await world.open(id);
    expect(await viewer.closed).toMatchObject({ reason });
    const { attempts } = (
      await world.ask('GET', `/${id}/attempts`)
    ).json<RemoteDesktopAttempts>();
    expect(attempts[0].problem).toBe(reason);
  });
});

function codes(code: string, problem: string | null = null) {
  return { type: 'RemoteTargetError', code, problem };
}
