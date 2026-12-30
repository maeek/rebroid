import { Logger, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  LIBVIRT_INVENTORY,
  LIBVIRT_MACHINE_LIFECYCLE,
  type LibvirtInventoryPort,
  type LibvirtMachineLifecyclePort,
} from '@rebroid/libvirt-adapter/contracts';
import { startCable } from '@rebroid/agent-protocol/testing';
import { FakeDaemon, until } from '@rebroid/libvirt-adapter/testing';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { connect, createServer, type AddressInfo, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Server as SshServer, utils } from 'ssh2';
import { orchestratorMigrations } from '../database/migrations';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import {
  HOST_AGENTS,
  type HostAgentsPort,
} from '../host-agents/contracts/host-agents.port';
import { serveHostAgents } from '../host-agents/testing/serve-host-agents';
import { LIBVIRT_HOSTS } from './contracts/libvirt-hosts.port';
import type { LibvirtHostsService } from './hosts/libvirt-hosts.service';
import { LibvirtModule } from './libvirt.module';
import { setWorkflowKeyring } from '../database/workflow-keyring';

const AGENT = resolve(__dirname, '../../../host-agent/dist/index.js');

@Module({
  providers: [
    {
      provide: FeatureFlagsService,
      useValue: { isEnabled: () => true, subscribe: () => () => undefined },
    },
  ],
  exports: [FeatureFlagsService],
})
class EveryFeatureModule {}

const listening = async (server: Server | SshServer): Promise<number> => {
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return (server.address() as AddressInfo).port;
};

const freePort = async (): Promise<number> => {
  const server = createServer();
  const port = await listening(server);
  await new Promise((done) => server.close(done));
  return port;
};

/** An sshd whose every command reaches the libvirt daemon at `socketPath`. */
const createSshd = (socketPath: string) =>
  new SshServer(
    { hostKeys: [utils.generateKeyPairSync('ed25519').private] },
    (connection) => {
      connection.on('error', () => undefined);
      connection.on('authentication', (login) =>
        login.method === 'publickey'
          ? login.accept()
          : login.reject(['publickey']),
      );
      connection.on('session', (accept) =>
        accept().on('exec', (acceptExec) => {
          const channel = acceptExec();
          const daemon = connect(socketPath);
          daemon.on('error', () => undefined);
          channel.pipe(daemon).pipe(channel);
        }),
      );
    },
  );

/**
 * The whole way from a new host to its machines: the orchestrator's modules
 * and the built agent in a process of its own. Only libvirtd is a fake.
 */
describe('the built agent process', () => {
  jest.setTimeout(60_000);

  const saved = { ...process.env };
  let directory: string;
  let port: number;
  let orchestrator: TestingModule | null;
  let rebroid: Awaited<ReturnType<typeof serveHostAgents>> | null;
  let cleanups: (() => unknown)[];

  const startOrchestrator = async () => {
    const module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [
            () => ({
              app: {
                hostAgents: {
                  image: 'registry.example/host-agent:v1.2.3',
                },
                streamRelay: { socketPath: '', sharedSecret: '' },
              },
            }),
          ],
        }),
        TypeOrmModule.forRoot({
          type: 'better-sqlite3',
          database: join(directory, 'orchestrator.sqlite'),
          autoLoadEntities: true,
          migrations: orchestratorMigrations,
          migrationsRun: true,
        }),
        LibvirtModule,
      ],
    })
      .overrideModule(FeatureFlagsModule)
      .useModule(EveryFeatureModule)
      .compile();
    await module.init();
    rebroid = await serveHostAgents(
      module.get<HostAgentsPort>(HOST_AGENTS),
      port,
    );
    orchestrator = module;
  };

  const stopOrchestrator = async () => {
    await orchestrator?.close();
    orchestrator = null;
    await rebroid?.close();
    rebroid = null;
  };

  const address = () => `http://127.0.0.1:${port}`;
  const running = () => {
    if (!orchestrator) throw new Error('The orchestrator is not running.');
    return orchestrator;
  };
  const hosts = () => running().get<LibvirtHostsService>(LIBVIRT_HOSTS);
  const host = (id: string) =>
    hosts()
      .list()
      .find((each) => each.id === id);
  const connected = (id: string) =>
    until(
      `host ${id} to be connected`,
      () => host(id)?.kind === 'agent' && host(id)?.state.state === 'connected',
      10_000,
    );
  const machinesOf = async (id: string) => {
    const inventory = running().get<LibvirtInventoryPort>(LIBVIRT_INVENTORY);
    const { machines } = await inventory.readHostSnapshot(id);
    return machines.map(({ name }) => name);
  };

  /** A libvirt daemon on a socket of its own, and agents that run next to it. */
  const startMachine = async (name: string, machines: number) => {
    const machineDir = join(directory, name);
    await mkdir(machineDir);
    const socketPath = join(machineDir, 'libvirt-sock');
    const daemon = new FakeDaemon(machines);
    const server = await daemon.listen(socketPath);
    cleanups.push(() => server.close());

    /** The agent with the environment its container gets from the enrolment command. */
    const startAgent = (command = '') => {
      const [, token = ''] = /REBROID_AGENT_TOKEN=(\S+)/.exec(command) ?? [];
      const child = spawn(process.execPath, [AGENT], {
        env: {
          LIBVIRT_SOCKET_DIR: machineDir,
          DOCKER_SOCKET_PATH: join(machineDir, 'docker.sock'),
          REBROID_AGENT_STATE_DIR: join(machineDir, 'state'),
          REBROID_AGENT_TOKEN: token,
          REBROID_VERSION: 'v1.2.3',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      cleanups.push(() => child.kill('SIGKILL'));
      let output = '';
      for (const stream of [child.stdout, child.stderr]) {
        stream.on('data', (chunk) => (output += String(chunk)));
      }
      const exited = once(child, 'exit').then(([code]) => code as number);
      return {
        output: () => output,
        /** Sends the signal of `docker stop`. Resolves with the exit code. */
        stop: () => {
          child.kill('SIGTERM');
          return exited;
        },
      };
    };
    return { daemon, socketPath, startAgent };
  };

  beforeEach(async () => {
    if (!existsSync(AGENT)) {
      throw new Error(
        'Build the agent first: corepack pnpm exec turbo run build --filter=rebroid-host-agent',
      );
    }
    Logger.overrideLogger(false);
    setWorkflowKeyring('a'.repeat(64));
    directory = await mkdtemp(join(tmpdir(), 'rebroid-'));
    port = await freePort();
    cleanups = [];
    await startOrchestrator();
  });

  afterEach(async () => {
    await stopOrchestrator();
    for (const cleanup of cleanups.reverse()) await cleanup();
    await rm(directory, { recursive: true });
    process.env = { ...saved };
  });

  it('serves its host through a cut and a restart of the orchestrator, until the host is removed', async () => {
    const { startAgent } = await startMachine('far', 2);
    const cable = await startCable(port);
    cleanups.push(() => cable.close());
    // Keeps the link open after the other host is removed.
    await hosts().createAgentHost({
      name: 'Spare',
      address: address(),
      virtualMachines: true,
      docker: false,
    });
    const { host: added, enrolment } = await hosts().createAgentHost({
      name: 'Far',
      address: cable.address,
      virtualMachines: true,
      docker: false,
    });
    const { id } = added;
    expect(added.state.state).toBe('not-enrolled');

    const agent = startAgent(enrolment.command);
    await connected(id);
    expect(host(id)).toMatchObject({
      agent: { version: 'v1.2.3', address: '127.0.0.1' },
      state: { info: { hostname: 'fake-host' } },
    });
    expect(await machinesOf(id)).toEqual(['vm-0', 'vm-1']);

    cable.cut();
    await until('the loss', () => host(id)?.state.state === 'unreachable');
    cable.restore();
    await connected(id);
    expect(await machinesOf(id)).toEqual(['vm-0', 'vm-1']);

    await stopOrchestrator();
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    await startOrchestrator();
    const startedAt = performance.now();
    await connected(id);
    expect(performance.now() - startedAt).toBeLessThan(8_000);
    expect(await machinesOf(id)).toEqual(['vm-0', 'vm-1']);
    expect(agent.output()).not.toContain('refused the connection');

    await hosts().remove(id);
    expect(host(id)).toBeUndefined();
    await until('the refusal', () => agent.output().includes('not-accepted'));
    expect(await agent.stop()).toBe(0);
    const again = startAgent(enrolment.command);
    await until('the refusal', () => again.output().includes('unknown-host'));
    expect(await again.stop()).toBe(0);
    expect(host(id)).toBeUndefined();
  });

  it('finishes a running change before it stops, unless it is told twice', async () => {
    const { daemon, startAgent } = await startMachine('far', 1);
    const { host: added, enrolment } = await hosts().createAgentHost({
      name: 'Far',
      address: address(),
      virtualMachines: true,
      docker: false,
    });
    const { id } = added;
    const [{ uuid }] = daemon.machines;
    const shutDown = () =>
      running()
        .get<LibvirtMachineLifecyclePort>(LIBVIRT_MACHINE_LIFECYCLE)
        .shutdown({ hostId: id, uuid });

    const agent = startAgent(enrolment.command);
    await connected(id);
    daemon.hung.add(uuid);
    const change = shutDown();
    await until('the change', () => daemon.waiting() === 1);
    let isStopped = false;
    const stopped = agent.stop().finally(() => (isStopped = true));
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(isStopped).toBe(false);
    daemon.release(uuid);
    await change;
    expect(await stopped).toBe(0);

    const next = startAgent();
    await connected(id);
    daemon.hung.add(uuid);
    const cutOff = expect(shutDown()).rejects.toMatchObject({
      kind: 'ConnectionLost',
    });
    await until('the change', () => daemon.waiting() === 1);
    void next.stop();
    await until('the stop', () => next.output().includes('Stopping'));
    expect(await next.stop()).toBe(1);
    await cutOff;
  });

  it('takes a host over from SSH', async () => {
    const { socketPath, startAgent } = await startMachine('kvm', 1);
    const sshd = createSshd(socketPath);
    const sshPort = await listening(sshd);
    cleanups.push(() => sshd.close());
    const { host: added } = await hosts().createSshHost({
      name: 'KVM',
      address: '127.0.0.1',
      port: sshPort,
      username: 'root',
    });
    const { id } = added;
    await until('SSH', () => host(id)?.state.state === 'connected', 10_000);
    expect(await machinesOf(id)).toEqual(['vm-0']);

    const { command } = await hosts().enrol(id, address(), { docker: false });
    expect(host(id)).toMatchObject({ kind: 'ssh', agent: null });
    startAgent(command);
    await connected(id);

    expect(host(id)).toMatchObject({
      name: 'KVM',
      ssh: null,
      agent: { version: 'v1.2.3' },
    });
    expect(await machinesOf(id)).toEqual(['vm-0']);
  });
});
