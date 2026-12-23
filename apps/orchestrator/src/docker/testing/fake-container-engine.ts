import type { ConfigService } from '@nestjs/config';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { rmSync } from 'node:fs';
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type Dockerode from 'dockerode';
import { DockerEngineService } from '../engine/services/docker-engine.service';

export const containerId = (seed: string) =>
  Buffer.from(seed).toString('hex').padEnd(64, '0').slice(0, 64);

interface ContainerFields {
  id?: string;
  name?: string;
  labels?: Record<string, string>;
  image?: string;
  hostname?: string;
  state?: Partial<Dockerode.ContainerInspectInfo['State']>;
  host?: Partial<Dockerode.HostConfig>;
  mounts?: Partial<Dockerode.ContainerInspectInfo['Mounts'][number]>[];
  stopTimeout?: number;
}

/** What the engine answers about a container that is nobody's but the user's. */
export const containerInspect = ({
  name = 'db',
  id = containerId(name),
  labels = {},
  image = 'postgres:17',
  hostname = id.slice(0, 12),
  state = {},
  host = {},
  mounts = [],
  stopTimeout,
}: ContainerFields = {}) =>
  ({
    Id: id,
    Name: `/${name}`,
    State: {
      Status: 'running',
      Running: true,
      Paused: false,
      Restarting: false,
      ...state,
    },
    HostConfig: {
      NetworkMode: 'bridge',
      PidMode: '',
      IpcMode: 'private',
      ...host,
    },
    Mounts: mounts,
    Config: {
      Hostname: hostname,
      Labels: labels,
      Image: image,
      ...(stopTimeout !== undefined && { StopTimeout: stopTimeout }),
    },
  }) as unknown as Dockerode.ContainerInspectInfo;

type Handler = (
  request: IncomingMessage,
  response: ServerResponse,
  body: string,
) => unknown;

/** A container engine on a socket of its own, which counts what it is asked. */
export const openFakeEngine = async () => {
  const socketPath = join(tmpdir(), `rebroid-${randomUUID().slice(0, 8)}.sock`);
  const containers: Dockerode.ContainerInspectInfo[] = [];
  const calls: string[] = [];
  /** Takes over the requests whose `METHOD /path` it matches. */
  const overrides: { matches: RegExp; handle: Handler }[] = [];
  const find = (reference: string) =>
    containers.find(({ Id }) => Id === reference) ??
    containers.find(({ Name }) => Name === `/${reference}`) ??
    containers.find(({ Id }) => Id.startsWith(reference));
  const setState = (container: Dockerode.ContainerInspectInfo, on: boolean) =>
    Object.assign(container.State, {
      Running: on,
      Status: on ? 'running' : 'exited',
    });
  const listed = (filters: string | null) => {
    const names = filters
      ? ((JSON.parse(filters) as { name?: string[] }).name ?? [])
      : [];
    return containers
      .filter(({ Name }) =>
        names.every((pattern) => new RegExp(pattern).test(Name)),
      )
      .map((container) => ({
        Id: container.Id,
        Names: [container.Name],
        Image: container.Config.Image,
        Labels: container.Config.Labels,
        State: container.State.Status,
        HostConfig: { NetworkMode: container.HostConfig.NetworkMode },
      }));
  };
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const url = new URL(request.url ?? '/', 'http://engine');
      const call = `${request.method} ${url.pathname}`;
      calls.push(`${request.method} ${request.url}`);
      const body = Buffer.concat(chunks).toString();
      const override = overrides.find(({ matches }) => matches.test(call));
      if (override) return void override.handle(request, response, body);
      const answer = (status: number, value?: unknown) => {
        response.writeHead(status, { 'Content-Type': 'application/json' });
        response.end(value === undefined ? undefined : JSON.stringify(value));
      };
      if (url.pathname === '/containers/json')
        return answer(200, listed(url.searchParams.get('filters')));
      const [, reference, action] =
        /^\/containers\/([^/]+)\/(\w+)$/.exec(url.pathname) ?? [];
      const container = reference && find(decodeURIComponent(reference));
      if (!container) return answer(404, { message: 'No such container' });
      if (action === 'json') return answer(200, container);
      const on = action === 'start' || action === 'restart';
      if (!on && action !== 'stop' && action !== 'kill')
        return answer(404, { message: 'page not found' });
      if (
        (action === 'start' && container.State.Running) ||
        (action === 'stop' && !container.State.Running)
      )
        return answer(304);
      setState(container, on);
      return answer(204);
    });
  });
  server.listen(socketPath);
  await once(server, 'listening');
  const environment = jest.replaceProperty(process, 'env', {
    ...process.env,
    DOCKER_HOST: `unix://${socketPath}`,
  });
  const settings: Record<string, unknown> = {
    'app.docker.socketPath': socketPath,
    'app.docker.requestTimeoutMs': 15_000,
    'app.docker.slowRequestWarningMs': 5_000,
    'app.docker.maxConcurrentReads': 4,
    'app.docker.longOperationTimeoutMs': 30_000,
    'app.docker.maxConcurrentLongOperations': 4,
    'app.docker.resourcePrefix': 'rebroid',
    'app.displaySidecar.containerName': 'rebroid-display-sidecar',
  };
  const config = {
    get: (key: string) => settings[key],
    getOrThrow: (key: string) => settings[key],
  } as ConfigService;
  const engine = new DockerEngineService(config);
  environment.restore();
  return {
    engine,
    config,
    containers,
    calls,
    /** The requests that change something. */
    changes: () => calls.filter((call) => call.startsWith('POST ')),
    socketPath,
    on: (matches: RegExp, handle: Handler) =>
      overrides.unshift({ matches, handle }),
    /** Adds a container, or puts another one in the place of its name. */
    put: (fields?: ContainerFields) => {
      const container = containerInspect(fields);
      const same = containers.findIndex(({ Name }) => Name === container.Name);
      if (same === -1) containers.push(container);
      else containers[same] = container;
      return container;
    },
    close: () => {
      server.closeAllConnections();
      server.close();
      rmSync(socketPath, { force: true });
    },
  };
};

export const randomContainerId = () => randomBytes(32).toString('hex');
