import {
  commandReachesHost,
  EngineError,
  resourceLabels,
  type EnginePorts,
} from '@rebroid/engine-adapter/contracts';
import {
  fakeContainer,
  fakeEnginePorts,
  seededEngineState,
} from '@rebroid/engine-adapter/testing';
import { describe, expect, it, vi } from 'vitest';
import type { RemoteDockerHost } from '../contracts/docker-hosts.port';
import { engineRejection } from '../hosts/engine-errors';
import { agentWorkloadContainers } from './agent-workload-containers';

const hostId = '6c0f3cb4-3c43-4b4f-9a43-58e0ad7b4f10';
const project = { 'com.docker.compose.project': 'agent' };
const allowed = { assertAllowed: () => {} };

/** An agent's host with the agent itself, a machine of another Rebroid and a database. */
const setup = () => {
  const state = seededEngineState();
  const db = fakeContainer({ name: 'db', image: 'postgres:18' });
  const agent = fakeContainer({
    name: 'host-agent',
    image: 'ghcr.io/maeek/rebroid/host-agent:1',
    labels: project,
  });
  const beside = fakeContainer({
    name: 'beside',
    image: 'nginx:1',
    labels: project,
  });
  const machine = fakeContainer({
    name: 'machine',
    labels: {
      [resourceLabels.managed]: 'true',
      [resourceLabels.reference]: 'device-1',
    },
  });
  const joined = fakeContainer({ name: 'joined' });
  joined.HostConfig.NetworkMode = `container:${agent.Id}`;
  state.containers.splice(0, Infinity, db, agent, beside, machine, joined);
  const { ports } = fakeEnginePorts({ hostId, state });
  const remote = vi.fn(
    () =>
      ({
        ports,
        inventory: { listContainers: () => ports.containers.list(hostId) },
      }) as unknown as RemoteDockerHost,
  );
  const containers = agentWorkloadContainers(hostId, remote, {
    container: null,
    displaySidecar: { name: 'rebroid-display-sidecar' },
  });
  const failOn = (method: keyof EnginePorts['containers'], error: Error) =>
    vi.spyOn(ports.containers, method).mockRejectedValueOnce(error as never);
  return { ports, remote, containers, db: { id: db.Id, name: 'db' }, failOn };
};

describe('the containers of an agent that workflows may use', () => {
  it('are those that belong to no Rebroid', async () => {
    const { containers } = setup();
    const names = (await containers.list()).map(({ name }) => name);
    expect(names).toContain('db');
    expect(names).not.toContain('host-agent');
    expect(names).not.toContain('beside');
    expect(names).not.toContain('machine');
    for (const name of ['host-agent', 'beside', 'machine', 'joined'])
      await expect(containers.find(name)).rejects.toMatchObject({
        reason: 'protected',
      });
    await expect(containers.find('d')).rejects.toMatchObject({
      reason: 'not-found',
    });
  });

  it('are changed once, and not when they are so already', async () => {
    const { ports, containers, db } = setup();
    const stop = vi.spyOn(ports.containers, 'stop');
    const onSent = vi.fn();
    const options = { ...allowed, onSent };
    await expect(containers.change(db, 'stop', options)).resolves.toEqual({
      changed: true,
    });
    await expect(containers.change(db, 'stop', options)).resolves.toEqual({
      changed: false,
    });
    expect(stop).toHaveBeenCalledOnce();
    expect(onSent).toHaveBeenCalledOnce();
  });

  it('stay as they are for an account that lost its rights, and after they were replaced', async () => {
    const { ports, containers, db } = setup();
    const stop = vi.spyOn(ports.containers, 'stop');
    const refuse = () => {
      throw new Error('No.');
    };
    await expect(
      containers.change(db, 'stop', { assertAllowed: refuse }),
    ).rejects.toThrow('No.');
    await expect(
      containers.change({ ...db, id: 'f'.repeat(64) }, 'stop', allowed),
    ).rejects.toMatchObject({ reason: 'replaced' });
    expect(stop).not.toHaveBeenCalled();
  });

  it('run commands, and say why they do not', async () => {
    const { containers, db, failOn } = setup();
    const run = () =>
      containers.run(
        db,
        { command: ['backup', '--all'] },
        { ...allowed, timeoutMs: 1_000 },
      );
    await expect(run()).resolves.toMatchObject({ stdout: 'backup --all' });
    const failures = [
      [new EngineError('timeout'), 'timeout'],
      [new EngineError('connection-lost'), 'uncertain'],
      [new EngineError('refused', commandReachesHost), 'host-access'],
      [new EngineError('unsupported'), 'explained'],
      [new EngineError('unavailable'), 'engine-away'],
    ] as const;
    for (const [error, reason] of failures) {
      failOn('runCommand', error);
      await expect(run()).rejects.toMatchObject({ reason });
    }
  });

  it('leave no doubt when only a read was lost, or the agent is away', async () => {
    const { containers, db, remote, failOn } = setup();
    failOn('inspect', new EngineError('connection-lost'));
    await expect(containers.read(db)).rejects.toMatchObject({
      reason: 'engine-away',
    });
    remote.mockImplementation(() => {
      throw engineRejection(new EngineError('unavailable'));
    });
    await expect(containers.change(db, 'start', allowed)).rejects.toMatchObject(
      { reason: 'engine-away' },
    );
  });
});
