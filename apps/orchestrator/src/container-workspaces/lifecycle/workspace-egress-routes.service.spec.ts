import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  beforeAll,
  vi,
} from 'vitest';
import { Logger } from '@nestjs/common';
import {
  admin,
  alice,
  openWorkspaceWorld,
  type WorkspaceWorld,
} from '../testing/workspace-world';

vi.mock('node:timers/promises', () => ({
  setTimeout: vi.fn().mockResolvedValue(undefined),
}));

let world: WorkspaceWorld;
let templateId: string;

beforeAll(() => {
  Logger.overrideLogger(false);
});
beforeEach(async () => {
  world = await openWorkspaceWorld();
  await world.addGateway('vpn');
  templateId = await world.addTemplate({
    name: 'Routed',
    settings: { network: { egressGatewayId: 'vpn' } },
  });
  world.egressRoutes.onModuleInit();
});
afterEach(async () => {
  world.egressRoutes.onModuleDestroy();
  await world.close();
});

const running = async () => {
  const { id } = await world.create(alice, { templateId });
  expect(await world.settled(id)).toBe(true);
  world.containers.calls.length = 0;
  return id;
};
const viewOf = (id: string) => world.workspaces.get(admin, id);

it('sends the traffic of a workspace through the gateway of its template', async () => {
  const id = await running();
  expect((await world.rows.find(id))?.egressGatewayId).toBe('vpn');
  expect(world.firewall.targets.at(-1)).toMatchObject({
    egressGatewayId: 'vpn',
  });
  expect(world.containers.of(id).container?.spec.dnsServers).toHaveLength(2);
});

it('counts templates and running workspaces as users of the gateway', async () => {
  const [source] = world.gateways.sources;
  const template = { id: templateId, name: 'Routed', kind: 'workspace' };
  expect(await source.listRouted('vpn')).toEqual([template]);
  const id = await running();
  expect(await source.listRouted('vpn')).toEqual([
    { id, name: 'Routed', kind: 'container' },
    template,
  ]);
  expect(await source.countRouted()).toEqual(new Map([['vpn', 2]]));
  expect(await source.listRouted('another')).toEqual([]);

  await world.workspaces.stop(alice, id);
  await world.settled(id);
  expect(await source.listRouted('vpn')).toEqual([template]);
  // A template alone does not keep the features on.
  expect(await source.listRouted()).toEqual([]);
});

it('keeps the gateway of a template from being deleted', async () => {
  await expect(
    world.db.query(`DELETE FROM egress_gateways WHERE id = 'vpn'`),
  ).rejects.toThrow('FOREIGN KEY');
});

it('refuses a start while the gateways are off', async () => {
  world.setFeature('feature.egress-gateways', false);
  await expect(world.create(admin, { templateId })).rejects.toMatchObject({
    status: 409,
    response: { message: expect.stringContaining('Egress gateways') },
  });
  // That it has a gateway is for administrators.
  await expect(world.create(alice, { templateId })).rejects.toMatchObject({
    status: 409,
    response: { message: expect.not.stringMatching(/gateway/i) },
  });
});

it('shows while the gateway does not connect, without its name', async () => {
  world.firewall.answer = {
    status: 'applied',
    message: 'Applied.',
    warning: 'Egress gateway vpn is tunnel down.',
  };
  const id = await running();
  const { state, problem } = await viewOf(id);
  expect(state).toBe('running');
  expect(problem).toMatchObject({ code: 'egress_gateway_down' });
  expect(problem?.message).not.toContain('vpn');

  await world.gateways.setState('vpn', 'reconnecting');
  expect((await viewOf(id)).problem).not.toBeNull();
  await world.gateways.setState('vpn', 'connected');
  expect((await viewOf(id)).problem).toBeNull();
  await world.gateways.setState('vpn', 'tunnel-down');
  expect((await viewOf(id)).problem).toMatchObject({
    code: 'egress_gateway_down',
  });
});

describe('a gateway with a new address', () => {
  const applied = 'apply policy: applied';

  it('gets the policies of the running workspaces again', async () => {
    const id = await running();
    await world.addStopped(alice, { egressGatewayId: 'vpn' });
    const [reapply] = world.gateways.reappliers;
    await reapply('another');
    expect(world.containers.calls).toEqual([]);
    await reapply('vpn');
    expect(world.containers.calls).toEqual([applied]);
    expect(world.firewall.targets.at(-1)).toMatchObject({ id });
  });

  it('is taken over by a complete snapshot when the firewall refuses one', async () => {
    await running();
    const [reapply] = world.gateways.reappliers;
    vi.spyOn(world.firewall, 'apply')
      .mockResolvedValueOnce({ status: 'error', message: 'Another section.' })
      .mockRejectedValueOnce(new Error('No address.'));
    await reapply('vpn');
    expect(world.containers.calls).toEqual(['reconcile']);
  });

  it('is applied after a start that may have read the old one', async () => {
    let arrive = () => undefined as void;
    world.images.hold = new Promise((resolve) => (arrive = resolve));
    const { id } = await world.create(alice, { templateId });
    const [reapply] = world.gateways.reappliers;
    // It does not wait for the download.
    await reapply('vpn');
    arrive();
    await world.settled(id);
    for (let turn = 0; turn < 30; turn += 1) await new Promise(setImmediate);
    expect(
      world.containers.calls.filter((call) => call === applied),
    ).toHaveLength(2);
  });
});

it('goes with its module', () => {
  world.egressRoutes.onModuleDestroy();
  expect(world.gateways.sources).toEqual([]);
  expect(world.gateways.reappliers).toEqual([]);
});
