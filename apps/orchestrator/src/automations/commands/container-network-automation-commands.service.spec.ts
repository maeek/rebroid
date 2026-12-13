import { AutomationEgressRoutesService } from '../egress/automation-egress-routes.service';
import { ContainerNetworkAutomationCommandsService } from './container-network-automation-commands.service';
import type { AutomationCommandContext } from './automation-command.types';

const setup = () => {
  const setRunRoute = jest.fn().mockResolvedValue({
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
    .find(({ uses }) => uses === 'container.network.setEgressGateway')!;
  const app = { id: 'phone', egressGatewayId: null };
  const run = (
    input: Record<string, unknown>,
    context: Partial<AutomationCommandContext> = {},
  ) =>
    command.execute(command.schema.parse(input), {
      app,
      runId: 'run-1',
      ...context,
    } as AutomationCommandContext);
  return { command, setRunRoute, app, run };
};

describe('container.network.setEgressGateway', () => {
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

  it('refuses external devices and switches outside a run', async () => {
    const { run, setRunRoute } = setup();

    await expect(
      run({ gateway: 'Netherlands' }, { app: { kind: 'external' } as never }),
    ).rejects.toMatchObject({
      response: {
        code: 'conflict',
        message: expect.stringContaining('requires a managed device'),
      },
    });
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
