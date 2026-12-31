import { describe, it, expect, afterEach, beforeAll, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { findWorkspaceImage, startImageOf } from '../catalog/workspace-images';
import type { ContainerWorkspace } from '../persistence/container-workspace.entity';
import {
  openWorkspaceWorld,
  type WorkspaceSettings,
  type WorkspaceWorld,
} from '../testing/workspace-world';

vi.mock('node:timers/promises', () => ({
  setTimeout: vi.fn().mockResolvedValue(undefined),
}));

const workspace = {
  id: 'workspace-1',
  networkName: 'rebroid-workspace-1',
  homeVolume: 'rebroid-workspace-home-1',
  address: '10.213.0.2',
  containerId: 'container-1',
  memoryMb: 2_048,
  cpus: 1,
  clipboard: true,
  uploads: true,
  allowInternet: true,
  allowCidrs: '[]',
  egressGatewayId: null,
} as ContainerWorkspace;
const image = startImageOf(findWorkspaceImage('browser')!);
const startup = { appArguments: '', command: [], environment: [] };

const target = {
  id: 'workspace-1',
  machineKind: 'container-workspace',
  containerId: 'container-1',
  networkName: 'rebroid-workspace-1',
  networkIp: '10.213.0.2',
  networkPolicyEnabled: true,
  networkPolicyAllowInternet: true,
  networkPolicyAllowCidrs: '[]',
  networkPolicyRevision: 0,
  egressGatewayId: null,
  reachesRebroid: false,
  runsWithoutFirewall: false,
};

describe('starting a container behind its firewall policy', () => {
  let world: WorkspaceWorld;

  /** A created container, with only what happens next in `calls`. */
  const open = async (settings: Partial<WorkspaceSettings> = {}) => {
    world = await openWorkspaceWorld(settings);
    await world.runtime.create(workspace, image, startup);
    world.containers.calls.length = 0;
  };
  const isRunning = () => world.containers.of('workspace-1').container?.running;

  beforeAll(() => {
    Logger.overrideLogger(false);
  });
  afterEach(() => world.close());

  it('blocks the subnet until the policy is in place', async () => {
    await open();
    await world.runtime.start(workspace);
    expect(world.containers.calls).toEqual([
      'guard',
      'start container',
      'apply policy: applied',
      'release guard',
    ]);
    expect(world.firewall.targets).toEqual([target, target]);
    expect(isRunning()).toBe(true);
  });

  it.each(['feature off', 'agent silent'])(
    'refuses to start without a working firewall: %s',
    async (reason) => {
      await open();
      if (reason === 'feature off') world.setFeature('feature.firewall', false);
      else world.firewall.guardFails = true;
      await expect(world.runtime.start(workspace)).rejects.toMatchObject({
        status: 409,
        response: { code: 'workspace_needs_firewall' },
      });
      expect(world.containers.calls).toEqual([]);
      expect(isRunning()).toBe(false);
    },
  );

  it('stops the container before it releases the guard when the policy fails', async () => {
    await open();
    world.firewall.answer = { status: 'error', message: 'No rules.' };
    await expect(world.runtime.start(workspace)).rejects.toMatchObject({
      response: { code: 'workspace_needs_firewall' },
    });
    expect(world.containers.calls).toEqual([
      'guard',
      'start container',
      ...Array.from({ length: 10 }, () => 'apply policy: error'),
      'stop container within 10 s',
      'release guard',
    ]);
    expect(isRunning()).toBe(false);
  });

  it('says what the engine refused when the container does not start', async () => {
    await open();
    world.containers.before = (call) => {
      if (call.startsWith('start')) throw new Error('No such device.');
    };
    await expect(world.runtime.start(workspace)).rejects.toThrow(
      'No such device.',
    );
    expect(world.containers.calls).toEqual([
      'guard',
      'stop container within 10 s',
      'release guard',
    ]);
  });

  it('keeps the guard when the container cannot be stopped', async () => {
    await open();
    world.containers.before = (call) => {
      if (!call.startsWith('start')) throw new Error('The engine is broken.');
    };
    vi.spyOn(world.firewall, 'apply').mockRejectedValue(
      new Error('No address.'),
    );
    await expect(world.runtime.start(workspace)).rejects.toThrow(
      'The engine is broken.',
    );
    expect(world.containers.calls).toEqual(['guard', 'start container']);
  });

  describe('in a deployment that opens the local network', () => {
    it('adds the private ranges to the policy and still keeps Rebroid out', async () => {
      await open({ allowLan: true });
      await world.runtime.start(workspace);
      expect(world.firewall.targets[0]).toEqual({
        ...target,
        networkPolicyAllowCidrs:
          '["10.0.0.0/8","172.16.0.0/12","192.168.0.0/16"]',
        runsWithoutFirewall: true,
      });
    });

    it('starts without a policy while the firewall is off', async () => {
      await open({ allowLan: true });
      world.setFeature('feature.firewall', false);
      expect(world.runtime.firewallMissing()).toBe(false);
      await world.runtime.start(workspace);
      expect(world.containers.calls).toEqual(['start container']);
    });

    it('takes back a guard whose answer was lost', async () => {
      await open({ allowLan: true });
      world.firewall.guardFails = true;
      await world.runtime.start(workspace);
      expect(world.containers.calls).toEqual([
        'remove guard',
        'start container',
      ]);
    });

    it('still stops the container when the policy fails after the guard', async () => {
      await open({ allowLan: true });
      world.firewall.answer = { status: 'error', message: 'No rules.' };
      await expect(world.runtime.start(workspace)).rejects.toMatchObject({
        response: { code: 'workspace_needs_firewall' },
      });
      expect(isRunning()).toBe(false);
    });

    it.each([
      ['no internet', { allowInternet: false }, '[]'],
      [
        'a gateway',
        { egressGatewayId: 'vpn', allowCidrs: '["192.168.1.0/24"]' },
        '["192.168.1.0/24"]',
      ],
    ])(
      'opens nothing more to a workspace with %s',
      async (_what, network, allowed) => {
        await open({ allowLan: true });
        await world.runtime.start({ ...workspace, ...network });
        expect(world.firewall.targets[0]).toMatchObject({
          networkPolicyAllowCidrs: allowed,
          runsWithoutFirewall: false,
        });
      },
    );

    it.each([
      { allowInternet: false },
      { allowCidrs: '["192.168.1.0/24"]' },
      { egressGatewayId: 'vpn' },
    ])('needs the firewall for %j', async (network) => {
      await open({ allowLan: true });
      const limited = { ...workspace, ...network };
      expect(world.runtime.firewallMissing(limited)).toBe(false);
      world.firewall.guardFails = true;
      await expect(world.runtime.start(limited)).rejects.toMatchObject({
        response: { code: 'workspace_needs_firewall' },
      });

      world.firewall.guardFails = false;
      world.setFeature('feature.firewall', false);
      expect(world.runtime.firewallMissing(limited)).toBe(true);
      expect(world.runtime.firewallTurnedOff(limited)).toBe(true);
      await expect(world.runtime.start(limited)).rejects.toMatchObject({
        response: { code: 'workspace_needs_firewall' },
      });
      expect(world.containers.calls).not.toContain('start container');
    });
  });

  it('says why a routed workspace has no internet, and has no guard to release', async () => {
    await open();
    world.firewall.guardToken = null;
    world.firewall.answer = {
      status: 'applied',
      message: 'Applied.',
      warning: 'Egress gateway VPN is tunnel down.',
    };
    await expect(
      world.runtime.start({ ...workspace, egressGatewayId: 'vpn' }),
    ).resolves.toBe('Egress gateway VPN is tunnel down.');
    expect(world.containers.calls).toEqual([
      'guard',
      'start container',
      'apply policy: applied',
    ]);
  });
});

it.each([
  ['on', false, null, false],
  ['missing', false, 'missing', false],
  ['turned off', false, 'off', true],
  ['turned off where the LAN is open', true, 'off', false],
] as const)(
  'tells a firewall that was turned off from one that is not there: %s',
  async (_what, allowLan, change, turnedOff) => {
    const world = await openWorkspaceWorld({ allowLan });
    try {
      if (change === 'missing') world.setMissing('feature.firewall', true);
      if (change === 'off') world.setFeature('feature.firewall', false);
      expect(world.runtime.firewallTurnedOff(workspace)).toBe(turnedOff);
    } finally {
      await world.close();
    }
  },
);

it('gives every container a token of its own', async () => {
  const world = await openWorkspaceWorld();
  try {
    const tokenOf = () =>
      world.containers
        .of('workspace-1')
        .container?.spec.env.find((entry) =>
          entry.startsWith('SELKIES_MASTER_TOKEN='),
        );
    await world.runtime.create(workspace, image, startup);
    const first = tokenOf();
    await world.runtime.create(workspace, image, startup);
    // 32 bytes in base64url.
    expect(first).toMatch(/^SELKIES_MASTER_TOKEN=[\w-]{43}$/);
    expect(tokenOf()).not.toBe(first);
  } finally {
    await world.close();
  }
});
