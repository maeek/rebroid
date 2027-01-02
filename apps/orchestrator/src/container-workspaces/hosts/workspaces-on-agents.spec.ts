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
import { AgentLinkError } from '@rebroid/agent-protocol';
import { openZones } from '../../zones/testing/open-zones';
import { agentFailure } from '../testing/fake-workspace-agents';
import type { TemplateChanges } from '../testing/template-request';
import {
  admin,
  alice,
  openWorkspaceWorld,
  type WorkspaceWorld,
} from '../testing/workspace-world';

vi.mock('node:timers/promises', () => ({
  setTimeout: vi.fn().mockResolvedValue(undefined),
}));

const lab = '6b3f0d2a-4c1e-4f7a-9a51-0c2d7e1f8a01';
const attic = '7c4f1e3b-5d2f-4a8b-8b62-1d3e8f2a9b12';
const closed = '8d5a2f4c-6e3a-4b9c-9c73-2e4f9a3b0c23';
const signal = new AbortController().signal;

let world: WorkspaceWorld;

beforeAll(() => {
  Logger.overrideLogger(false);
});
beforeEach(async () => {
  world = await openWorkspaceWorld({}, openZones([closed]));
});
afterEach(() => world.close());

/** A workspace of a template that runs on these servers, once its start is over. */
const start = async (servers: string[] | null, template?: TemplateChanges) => {
  const templateId = await world.addTemplate({ servers, ...template });
  const { id } = await world.create(alice, { templateId });
  await world.settled(id);
  return id;
};
const rowOf = async (id: string) => (await world.rows.find(id))!;
const viewOf = (id: string) => world.workspaces.get(admin, id);
const stop = async (id: string) => {
  await world.workspaces.stop(alice, id);
  return world.settled(id);
};
const startAgain = async (id: string) => {
  await world.workspaces.start(alice, undefined, id);
  return world.settled(id);
};
const refused = (code: string) => ({
  response: expect.objectContaining({ code }),
});
/** Lets what an agent's coming or leaving set off finish. */
const checked = async () => {
  await new Promise((resolve) => setImmediate(resolve));
  await world.watch.check();
};

describe('a workspace on the host of an agent', () => {
  it('runs there, and nothing of it on this server', async () => {
    const agent = world.addAgent(lab);
    const id = await start([lab], {
      settings: {
        network: { internet: false, localNetworks: ['192.168.7.0/24'] },
      },
    });
    expect(await viewOf(id)).toMatchObject({
      state: 'running',
      problem: null,
      server: { id: lab, name: 'Lab', state: 'ready' },
    });
    expect(world.containers.calls).toEqual([]);
    expect(agent.pulled).toHaveLength(1);
    expect(agent.created).toEqual([
      expect.objectContaining({
        id,
        keepsHome: true,
        policy: { allowInternet: false, allowCidrs: ['192.168.7.0/24'] },
        env: expect.arrayContaining(['TZ=Asia/Tokyo']),
      }),
    ]);

    expect(await stop(id)).toBe(true);
    expect(agent.containers.of(id).container?.running).toBe(false);
    await world.workspaces.remove(alice, id, { deleteHome: true });
    expect(await world.settled(id)).toBe(true);
    expect(agent.containers.of(id)).toEqual({
      container: undefined,
      network: undefined,
      volumes: [],
    });
  });

  it('opens none of the local network of the agent when this server opens its own', async () => {
    await world.close();
    world = await openWorkspaceWorld({ allowLan: true });
    const agent = world.addAgent(lab);
    await start([lab]);
    expect(agent.created[0].policy).toEqual({
      allowInternet: true,
      allowCidrs: [],
    });
  });

  it('needs the firewall of the agent, and not that of this server', async () => {
    const agent = world.addAgent(lab);
    world.setFeature('feature.firewall', false);
    await start([lab]);
    agent.problem = 'no_firewall';
    await expect(start([lab])).rejects.toMatchObject(
      refused('workspace_needs_firewall'),
    );
    await expect(world.hosts.describe()).resolves.toEqual({
      servers: [
        expect.objectContaining({ id: 'local', problem: null }),
        expect.objectContaining({
          id: lab,
          state: 'ready',
          problem: expect.objectContaining({
            code: 'workspace_needs_firewall',
          }),
        }),
      ],
    });
  });

  it('shares no addresses with one on another host, and moves on from those in use there', async () => {
    const agent = world.addAgent(lab);
    const [here, there] = [await start(['local']), await start([lab])];
    const { subnet } = await rowOf(here);
    expect((await rowOf(there)).subnet).toBe(subnet);

    await stop(there);
    agent.containers.takenSubnets.add(subnet);
    expect(await startAgain(there)).toBe(true);
    expect((await rowOf(there)).subnet).not.toBe(subnet);
  });

  it('says what the agent could not do, and leaves nothing behind', async () => {
    const agent = world.addAgent(lab);
    agent.before = (name) => {
      if (name === 'workspaces.start') throw agentFailure('engine_unavailable');
    };
    const id = await start([lab]);
    expect(await viewOf(id)).toMatchObject({
      state: 'stopped',
      problem: { code: 'container_engine_unavailable' },
    });
    expect(agent.containers.containers.size).toBe(0);
  });

  it('waits for a download while the agent is away for a moment', async () => {
    const agent = world.addAgent(lab);
    let asked = 0;
    agent.before = (name) => {
      if (name !== 'workspaces.pullProgress') return;
      asked += 1;
      if (asked < 5) throw new AgentLinkError('not-connected');
    };
    expect(await viewOf(await start([lab]))).toMatchObject({
      state: 'running',
    });
    agent.before = () => undefined;
    agent.images.clear();
    agent.phases = ['failed'];
    expect((await viewOf(await start([lab]))).problem).toMatchObject({
      code: 'upstream_error',
    });
  });
});

describe('where a workspace starts', () => {
  it('takes the server with the most free memory that the template names', async () => {
    world.addAgent(lab);
    world.addAgent(attic, 'Attic').memory.freeMb = 48_000;
    const hostOf = async (servers: string[] | null) =>
      (await rowOf(await start(servers))).hostId;
    expect(await hostOf(null)).toBe(attic);
    expect(await hostOf(['local', lab])).toBe('local');
    expect(await hostOf([lab])).toBe(lab);
  });

  it('counts the memory that was promised there', async () => {
    const agent = world.addAgent(lab);
    agent.memory = { totalMb: 5_000, freeMb: 5_000 };
    await start([lab]);
    await start([lab]);
    await expect(start([lab])).rejects.toMatchObject(
      refused('workspace_host_memory'),
    );
    // Only that host is full.
    expect((await rowOf(await start([lab, 'local']))).hostId).toBe('local');
  });

  it('leaves out the servers outside the zones of the account', async () => {
    world.addAgent(closed).memory.freeMb = 60_000;
    expect((await rowOf(await start(null))).hostId).toBe('local');
    await expect(start([closed])).rejects.toMatchObject(
      refused('agent_not_allowed'),
    );
  });

  it('goes back to its saved files, and anywhere else without any', async () => {
    const agent = world.addAgent(lab);
    agent.memory.freeMb = 48_000;
    const kept = await start(null);
    const temporary = await start(null, { home: 'temporary' });
    for (const id of [kept, temporary]) {
      expect((await rowOf(id)).hostId).toBe(lab);
      await stop(id);
    }
    agent.memory.freeMb = 4_096;
    expect(await startAgain(temporary)).toBe(true);
    expect((await rowOf(temporary)).hostId).toBe('local');
    expect(await startAgain(kept)).toBe(true);
    expect((await rowOf(kept)).hostId).toBe(lab);
  });

  it('does not leave its saved files for a template that no longer runs there', async () => {
    world.addAgent(lab);
    const id = await start([lab]);
    await stop(id);
    const { templateId } = await rowOf(id);
    await world.db.query(
      `UPDATE container_workspace_templates SET hostIds = '["local"]' WHERE id = ?`,
      [templateId],
    );
    await expect(startAgain(id)).rejects.toMatchObject(
      refused('workspace_template_unavailable'),
    );
  });

  it('keeps one with an egress gateway on this server', async () => {
    world.addAgent(lab).memory.freeMb = 60_000;
    await world.addGateway('vpn');
    const settings = { network: { egressGatewayId: 'vpn' } };
    expect((await rowOf(await start(null, { settings }))).hostId).toBe('local');
    await expect(
      world.addTemplate({ servers: [lab], settings }),
    ).rejects.toMatchObject({ response: { fields: ['servers'] } });
  });

  it.each([
    ['its agent is away', () => world.agents.disconnect(lab)],
    ['its Docker is off', () => world.agents.update(lab, { docker: false })],
    ['its agent is off', () => world.agents.update(lab, { enabled: false })],
  ])('starts none on a server while %s', async (_why, change) => {
    world.addAgent(lab).memory.freeMb = 60_000;
    change();
    await expect(start([lab])).rejects.toMatchObject(
      refused('workspace_agent_unavailable'),
    );
    expect((await rowOf(await start(null))).hostId).toBe('local');
  });
});

describe('an agent that comes and goes', () => {
  beforeEach(() => world.watch.onApplicationBootstrap());
  afterEach(() => world.watch.onModuleDestroy());

  it('leaves its workspaces as they are while it is away', async () => {
    const agent = world.addAgent(lab);
    const id = await start([lab]);
    world.agents.disconnect(lab);
    await checked();
    expect((await rowOf(id)).desiredState).toBe('running');
    expect((await viewOf(id)).server.state).toBe('away');

    agent.containers.of(id).container!.running = false;
    world.agents.connect(lab);
    await checked();
    expect(await viewOf(id)).toMatchObject({
      state: 'stopped',
      problem: { code: 'workspace_not_running' },
      server: { state: 'ready' },
    });
  });

  it('removes what runs there without a workspace', async () => {
    const agent = world.addAgent(lab);
    const id = await start([lab]);
    await world.db.query('DELETE FROM container_workspaces');
    await checked();
    expect(agent.containers.of(id).container).toBeUndefined();
    // The saved files stay.
    expect(agent.containers.of(id).volumes).toHaveLength(1);
  });

  it('can have its workspaces deleted after it was, and starts none', async () => {
    world.addAgent(lab);
    const id = await start([lab]);
    world.agents.remove(lab);
    await checked();
    expect(await viewOf(id)).toMatchObject({
      state: 'stopped',
      server: { id: lab, name: null, state: 'removed' },
    });
    await expect(startAgain(id)).rejects.toMatchObject(
      refused('workspace_server_removed'),
    );
    await world.workspaces.remove(alice, id, { deleteHome: true });
    expect(await world.settled(id)).toBe(true);
    expect(await world.rows.find(id)).toBeNull();
  });
});

describe('turning containers off', () => {
  beforeEach(() => world.shutdown.onModuleInit());
  afterEach(() => world.shutdown.onModuleDestroy());

  it('stops those of an agent that is away when it comes back', async () => {
    const agent = world.addAgent(lab);
    const [here, there] = [await start(['local']), await start([lab])];
    world.agents.disconnect(lab);
    world.setFeature('feature.container-workspaces', false);
    await world.shutdown.teardown(2, signal);
    expect(world.containers.of(here).container).toBeUndefined();
    expect(agent.containers.of(there).container?.running).toBe(true);

    world.agents.connect(lab);
    await vi.waitFor(async () =>
      expect((await rowOf(there)).desiredState).toBe('stopped'),
    );
    expect(agent.containers.of(there).container).toBeUndefined();
  });

  it('leaves those of agents alone when the firewall of this server is turned off', async () => {
    const agent = world.addAgent(lab);
    const id = await start([lab]);
    await expect(world.shutdown.impact()).resolves.toEqual([
      { kind: 'container-workspace', count: 1 },
    ]);
    world.setFeature('feature.firewall', false);
    await world.watch.check();
    expect(agent.containers.of(id).container?.running).toBe(true);
  });
});
