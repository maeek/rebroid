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

  describe('in a deployment that opens the local network', () => {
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
