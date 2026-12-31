import { describe, it, expect, vi } from 'vitest';
import { managedPorts } from '../../android-apps/testing/android-ports';
import { AutomationEgressRoutesService } from '../egress/automation-egress-routes.service';
import { ContainerNetworkAutomationCommandsService } from './container-network-automation-commands.service';
import type { AutomationCommandContext } from './automation-command.types';

const setup = () => {
  const setRunRoute = vi.fn().mockResolvedValue({
    gatewayId: 'gw-nl',
    gatewayName: 'Netherlands',
    state: 'connected',
    exitIp: '203.0.113.9',
    exitCountry: 'NL',
  });
  const service = new ContainerNetworkAutomationCommandsService({
    setRunRoute,
  } as unknown as AutomationEgressRoutesService);
  const command = service
    .list()
    .find(({ uses }) => uses === 'android.network.setEgressGateway')!;
  const app: { id: string; egressGatewayId: string | null } = {
    id: 'phone',
    egressGatewayId: null,
  };
  const run = (
    input: Record<string, unknown>,
    context: Partial<AutomationCommandContext> = {},
  ) =>
    command.execute(command.schema.parse(input), {
      ...managedPorts(app),
      runId: 'run-1',
      ...context,
    });
  return { command, setRunRoute, app, run };
};

describe('android.network.setEgressGateway', () => {
  it('needs network automation and egress gateway permissions', () => {
    expect(setup().command.requiredPermissions).toEqual([
      'automations:manage-network',
      'applications:use-egress-gateways',
    ]);
  });

  it('switches the run target and reports the gateway and exit IP', async () => {
    const { run, setRunRoute, app } = setup();
    const signal = new AbortController().signal;

    const result = await run(
      { gateway: ' Netherlands ', waitForExitIpChange: true },
      { abortSignal: signal },
    );

    expect(setRunRoute).toHaveBeenCalledWith({
      runId: 'run-1',
      deviceId: 'phone',
      gateway: 'Netherlands',
      waitForExitIpChange: true,
      aiDriven: false,
      signal,
    });
    expect(app.egressGatewayId).toBe('gw-nl');
    expect(result.summary).toBe(
      'Routed through Netherlands. Exit IP 203.0.113.9 (NL).',
    );
  });

  it('marks a switch the device agent chose', async () => {
    const { run, setRunRoute } = setup();

    await run({ gateway: null }, { aiDriven: true });

    expect(setRunRoute).toHaveBeenCalledWith(
      expect.objectContaining({ gateway: null, aiDriven: true }),
    );
  });

  it('rejects waiting for a new exit IP when routing Direct', () => {
    expect(() =>
      setup().command.schema.parse({
        gateway: null,
        waitForExitIpChange: true,
      }),
    ).toThrow('Waiting for a new exit IP needs an egress gateway.');
  });

  it('refuses switches outside a run', async () => {
    const { run, setRunRoute } = setup();

    await expect(
      run({ gateway: 'Netherlands' }, { runId: undefined }),
    ).rejects.toMatchObject({
      response: {
        code: 'conflict',
        message: expect.stringContaining('only inside a workflow run'),
      },
    });
    expect(setRunRoute).not.toHaveBeenCalled();
  });
});

it('shows the changed policy to the conditions of later steps', async () => {
  const app = { id: 'phone', networkPolicyEnabled: false };
  const stored = {
    networkPolicyEnabled: true,
    networkPolicyAllowCidrs: '[]',
    networkPolicyAllowInternet: false,
  };
  const updateNetworkPolicy = vi.fn().mockResolvedValue(stored);
  const reset = new ContainerNetworkAutomationCommandsService()
    .list()
    .find(({ uses }) => uses === 'android.network.resetPolicy')!;

  await reset.execute(
    {},
    managedPorts(app, { networkPolicy: { updateNetworkPolicy } }),
  );

  expect(updateNetworkPolicy).toHaveBeenCalledWith('phone', {
    networkPolicyEnabled: true,
    networkPolicyAllowCidrs: [],
    networkPolicyAllowInternet: false,
  });
  expect(app).toEqual({ id: 'phone', ...stored });
});
