import { Logger } from '@nestjs/common';
import { findWorkspaceImage } from '../catalog/workspace-images';
import type { ContainerWorkspace } from '../persistence/container-workspace.entity';
import {
  openWorkspaceWorld,
  type WorkspaceSettings,
  type WorkspaceWorld,
} from '../testing/workspace-world';

jest.mock('node:timers/promises', () => ({
  setTimeout: jest.fn().mockResolvedValue(undefined),
}));

const workspace = {
  id: 'workspace-1',
  networkName: 'rebroid-workspace-1',
  homeVolume: 'rebroid-workspace-home-1',
  address: '10.213.0.2',
  containerId: 'container-1',
  memoryMb: 2_048,
  cpus: 1,
} as ContainerWorkspace;

const target = {
  id: 'workspace-1',
  kind: 'container-workspace',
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
    await world.runtime.create(workspace, findWorkspaceImage('browser')!);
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
    jest
      .spyOn(world.firewall, 'apply')
      .mockRejectedValue(new Error('No address.'));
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
      expect(world.runtime.firewallMissing).toBe(false);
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
      expect(world.runtime.firewallTurnedOff).toBe(turnedOff);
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
    const image = findWorkspaceImage('browser')!;
    await world.runtime.create(workspace, image);
    const first = tokenOf();
    await world.runtime.create(workspace, image);
    // 32 bytes in base64url.
    expect(first).toMatch(/^SELKIES_MASTER_TOKEN=[\w-]{43}$/);
    expect(tokenOf()).not.toBe(first);
  } finally {
    await world.close();
  }
});
