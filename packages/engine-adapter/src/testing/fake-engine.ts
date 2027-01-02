import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { rmSync } from 'node:fs';
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LocalEngine } from '../engine/local-engine';
import {
  FakeEngineAnswer,
  fakeImage,
  seededEngineState,
} from './fake-engine-state';

type Handler = (
  request: IncomingMessage,
  response: ServerResponse,
  body: string,
) => unknown;

/** One frame of a log, as the engine sends it. */
export const logFrame = (stream: 'stdout' | 'stderr', text: string) => {
  const payload = Buffer.from(text);
  const header = Buffer.alloc(8);
  header[0] = stream === 'stderr' ? 2 : 1;
  header.writeUInt32BE(payload.length, 4);
  return Buffer.concat([header, payload]);
};

export const fakeStats = {
  cpu_stats: { cpu_usage: { total_usage: 300 }, system_cpu_usage: 2_000 },
  precpu_stats: { cpu_usage: { total_usage: 100 }, system_cpu_usage: 1_000 },
  memory_stats: {
    usage: 5_000,
    limit: 10_000,
    stats: { inactive_file: 1_000 },
  },
  networks: { eth0: { rx_bytes: 7, tx_bytes: 9 } },
  blkio_stats: {
    io_service_bytes_recursive: [
      { major: 8, minor: 0, op: 'read', value: 11 },
      { major: 8, minor: 16, op: 'Read', value: 2 },
      { major: 8, minor: 0, op: 'write', value: 17 },
      { major: 8, minor: 0, op: 'Total', value: 30 },
    ],
  },
};

/** A container engine on a socket of its own, which records what it is asked. */
export const openFakeEngine = async (state = seededEngineState()) => {
  const socketPath = join(tmpdir(), `rebroid-${randomUUID().slice(0, 8)}.sock`);
  /** Method and path of every request, without the query. */
  const calls: string[] = [];
  /** The addresses of the requests with their queries, as an access log has them. */
  const addresses: string[] = [];
  const lostAnswers: RegExp[] = [];
  const overrides: { matches: RegExp; handle: Handler }[] = [];

  /** The answer to a request, or `undefined` for one the engine does not know. */
  const answerTo = (call: string, query: URLSearchParams, body: string) => {
    const [method, path] = call.split(' ');
    if (method === 'GET') {
      switch (path) {
        case '/info':
          return state.info;
        case '/containers/json': {
          const { volume } = JSON.parse(query.get('filters') || '{}') as {
            volume?: string[];
          };
          return state.containerRows(
            volume ? state.containersMounting(volume[0]) : state.containers,
          );
        }
        case '/images/json':
          return state.imageRows();
        case '/networks':
          return state.networks;
        case '/volumes':
          return { Volumes: state.volumes };
        case '/system/df':
          if (!state.buildCache)
            throw new FakeEngineAnswer(404, 'page not found');
          if (query.get('type') !== 'build-cache')
            throw new FakeEngineAnswer(400, 'unknown object type');
          return { BuildCache: state.buildCache };
      }
    }
    if (call === 'POST /build/prune') {
      // The engine reads the filters before it removes anything.
      JSON.parse(query.get('filters') ?? '{}');
      return { SpaceReclaimed: state.pruneBuildCache() };
    }
    const [, kind, reference, action] =
      /^\/(containers|images)\/(.+)\/(json|top|start|stop|restart|kill|pause|unpause|rename|stats|update)$/.exec(
        path,
      ) ??
      /^\/(networks)\/([^/]+)\/(connect|disconnect)$/.exec(path) ??
      /^\/(distribution)\/(.+)\/(json)$/.exec(path) ??
      /^\/(containers)\/(create)$/.exec(path) ??
      /^\/(containers|images|networks|volumes)\/(.+)$/.exec(path) ??
      [];
    const force = query.get('force') === 'true';
    switch (`${method} ${kind} ${action ?? ''}`) {
      case 'GET containers json':
        return state.container(reference);
      case 'GET containers stats':
        state.container(reference);
        return fakeStats;
      case 'GET containers top':
        return state.processes(reference);
      case 'POST containers ':
        return state.create(query.get('name') ?? '', JSON.parse(body));
      case 'GET distribution json':
        return state.distribution(reference);
      case 'POST networks connect': {
        const { Container, EndpointConfig } = JSON.parse(body) as {
          Container: string;
          EndpointConfig?: object;
        };
        return state.connect(reference, Container, EndpointConfig);
      }
      case 'POST containers start':
        return state.start(reference);
      case 'POST containers stop':
        return state.stop(reference);
      case 'POST containers restart':
        return state.restart(reference);
      case 'POST containers kill':
        return state.kill(reference);
      case 'POST containers pause':
        return state.pause(reference, true);
      case 'POST containers unpause':
        return state.pause(reference, false);
      case 'POST containers rename':
        return state.rename(reference, query.get('name') ?? '');
      case 'POST containers update':
        return state.update(reference, JSON.parse(body) as object);
      case 'DELETE containers ':
        return state.removeContainer(
          reference,
          force,
          query.get('v') === 'true',
        );
      case 'GET images json':
        return state.image(reference);
      case 'DELETE images ':
        state.removeImage(reference, force);
        return [];
      case 'GET networks ':
        return state.network(reference);
      case 'DELETE networks ':
        return state.removeNetwork(reference);
      case 'POST networks disconnect':
        return state.detach(
          reference,
          (JSON.parse(body) as { Container: string }).Container,
        );
      case 'GET volumes ':
        return state.volume(reference);
      case 'DELETE volumes ':
        return state.removeVolume(reference);
      default:
        throw new FakeEngineAnswer(404, 'page not found');
    }
  };

  const sendLogs = (path: string, query: URLSearchParams) => {
    state.container(path.split('/')[2]);
    const lines = state.logLines.map(
      (line, index) => `2026-01-01T00:00:0${index}.000000000Z ${line}\n`,
    );
    return Buffer.concat(
      lines
        .slice(-Number(query.get('tail')))
        .map((line) => logFrame('stdout', line)),
    );
  };

  const pull = (query: URLSearchParams) => {
    const tag = query.get('tag');
    const separator = tag?.startsWith('sha256:') ? '@' : ':';
    const image = [query.get('fromImage'), tag].filter(Boolean).join(separator);
    state.images.push(fakeImage(image));
    return `${JSON.stringify({ status: 'Downloading' })}\n`;
  };

  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const url = new URL(request.url ?? '/', 'http://engine');
      const path = decodeURIComponent(url.pathname);
      const call = `${request.method} ${path}`;
      calls.push(call);
      addresses.push(decodeURIComponent(request.url ?? ''));
      const body = Buffer.concat(chunks).toString();
      const override = overrides.find(({ matches }) => matches.test(call));
      if (override) return void override.handle(request, response, body);
      try {
        if (call === 'POST /images/create')
          return response.end(pull(url.searchParams));
        if (/^GET \/containers\/[^/]+\/logs$/.test(call))
          return response.end(sendLogs(path, url.searchParams));
        const answer = answerTo(call, url.searchParams, body);
        const lost = lostAnswers.findIndex((matches) => matches.test(call));
        if (lost >= 0) {
          lostAnswers.splice(lost, 1);
          return void request.socket.destroy();
        }
        // A detachment is answered with 200 and nothing in it.
        const empty = /\/(?:dis)?connect$/.test(path) ? 200 : 204;
        response.writeHead(answer === undefined ? empty : 200, {
          'Content-Type': 'application/json',
        });
        response.end(answer && JSON.stringify(answer));
      } catch (error) {
        const { statusCode, message } =
          error instanceof FakeEngineAnswer
            ? error
            : new FakeEngineAnswer(500, String(error));
        response.writeHead(statusCode, { 'Content-Type': 'application/json' });
        response.end(
          statusCode === 304 ? undefined : JSON.stringify({ message }),
        );
      }
    });
  });
  server.listen(socketPath);
  await once(server, 'listening');

  const engine = new LocalEngine({
    socketPath,
    requestTimeoutMs: 15_000,
    limits: {
      slowRequestWarningMs: 5_000,
      maxConcurrentReads: 4,
      longOperationTimeoutMs: 30_000,
      maxConcurrentLongOperations: 4,
    },
    resourcePrefix: 'rebroid',
    hostname: 'rebroid',
  });

  return {
    engine,
    state,
    calls,
    addresses,
    /** The requests that change something. */
    changes: () => calls.filter((call) => !call.startsWith('GET ')),
    /** Takes over the requests whose `METHOD /path` it matches. */
    on: (matches: RegExp, handle: Handler) =>
      overrides.unshift({ matches, handle }),
    /** Does the next request that matches, and says nothing about it. */
    loseAnswer: (matches: RegExp) => void lostAnswers.push(matches),
    close: () => {
      engine.stop();
      server.closeAllConnections();
      server.close();
      rmSync(socketPath, { force: true });
    },
  };
};

export type FakeEngine = Awaited<ReturnType<typeof openFakeEngine>>;
