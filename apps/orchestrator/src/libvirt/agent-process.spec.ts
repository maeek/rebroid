import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Logger, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  LIBVIRT_MACHINE_LIFECYCLE,
  type LibvirtMachineLifecyclePort,
} from '@rebroid/libvirt-adapter/contracts';
import { FakeDaemon, until } from '@rebroid/libvirt-adapter/testing';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createServer, type AddressInfo, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
import { builtFrom } from '../../../../test/built';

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

const listening = async (server: Server): Promise<number> => {
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return (server.address() as AddressInfo).port;
};

const freePort = async (): Promise<number> => {
  const server = createServer();
  const port = await listening(server);
  await new Promise((done) => server.close(done));
  return port;
};

/**
 * The whole way from a new host to its machines: the orchestrator's modules
 * and the built agent in a process of its own. Only libvirtd is a fake.
 */
describe('the built agent process', () => {
  vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

  const saved = { ...process.env };
  let agentFile: string;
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
      const child = spawn(process.execPath, [agentFile], {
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
    agentFile = await builtFrom('apps/host-agent/src/index.ts');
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
});
