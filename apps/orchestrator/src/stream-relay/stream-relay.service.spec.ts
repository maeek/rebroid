import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { shortenTimers } from '../../../../test/shorten-timers';
import { Logger } from '@nestjs/common';
import type { RemoteDesktopProtocol } from '@rebroid/core/contracts/remote-desktop-values';
import { type EventEmitter, once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import {
  createServer,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { text } from 'node:stream/consumers';
import { setTimeout as sleep } from 'node:timers/promises';
import { inspect } from 'node:util';
import { type WebSocket, WebSocketServer } from 'ws';
import {
  StreamRelayError,
  type StreamRelayPort,
} from './contracts/stream-relay.port';
import { StreamRelayService } from './stream-relay.service';

const SECRET = 'test-relay-secret';
const MASTER_TOKEN = 'test-master-token';
const SESSION_TOKEN = 'test-session-token';
const GUEST = '192.168.122.50';
const WORKSPACE = '10.213.4.18';
const SWITCHED =
  'HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: rebroid-tcp\r\n\r\n';

interface SeenRequest {
  route: string;
  headers: IncomingHttpHeaders;
}

let directory: string;
let socketPath: string;
let server: Server;
let sockets: Set<Socket>;
let seen: SeenRequest[];
/** Answers a plain request. */
let answer: (request: IncomingMessage, response: ServerResponse) => void;
/** Answers a request to switch protocols. */
let upgrade: (request: IncomingMessage, socket: Socket, head: Buffer) => void;
let logged: unknown[];
/** What an administrator allows on the server itself. */
let serverSshPort: number | null;

const serviceAt = (path: string) => {
  const values: Record<string, string> = {
    'app.streamRelay.socketPath': path,
    'app.streamRelay.sharedSecret': SECRET,
  };
  return new StreamRelayService(
    { getOrThrow: (key: string) => values[key] } as never,
    { readRemoteDesktopSettings: async () => ({ serverSshPort }) },
  );
};

const refuseWith = (status: number, body: string) => {
  answer = (request, response) => {
    request.resume();
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(body);
  };
  upgrade = (_request, socket) => {
    socket.end(
      `HTTP/1.1 ${status} Refused\r\nConnection: close\r\nContent-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`,
    );
  };
};

/** Also when it broke off, which `once` would fail with. */
const closeOf = (end: EventEmitter) =>
  new Promise<void>((resolve) => end.once('close', () => resolve()));

const failureOf = (attempt: Promise<unknown>): Promise<unknown> =>
  attempt.then(
    () => {
      throw new Error('The call was expected to fail.');
    },
    (error: unknown) => error,
  );

const target = { address: WORKSPACE, masterToken: MASTER_TOKEN };

/** Every call that reaches a target. */
const calls: [
  string,
  (relay: StreamRelayPort, signal?: AbortSignal) => Promise<unknown>,
][] = [
  ['openRdp', (relay, signal) => relay.openRdp(GUEST, signal)],
  ['openRemote', (relay, signal) => relay.openRemote(GUEST, 22, signal)],
  [
    'setWorkspaceTokens',
    (relay, signal) =>
      relay.setWorkspaceTokens(
        { address: WORKSPACE, masterToken: MASTER_TOKEN },
        { [SESSION_TOKEN]: { role: 'viewer' } },
        signal,
      ),
  ],
  [
    'openWorkspaceStream',
    (relay, signal) =>
      relay.openWorkspaceStream(WORKSPACE, SESSION_TOKEN, signal),
  ],
  [
    'uploadToWorkspace',
    (relay, signal) =>
      relay.uploadToWorkspace(
        WORKSPACE,
        SESSION_TOKEN,
        'a.txt',
        Readable.from(['text']),
        signal,
      ),
  ],
  [
    'sendInputToWorkspace',
    (relay, signal) =>
      relay.sendInputToWorkspace(
        WORKSPACE,
        SESSION_TOKEN,
        { kind: 'type', text: 'a' },
        signal,
      ),
  ],
  [
    'screenshotOfWorkspace',
    (relay, signal) => relay.screenshotOfWorkspace(target, signal),
  ],
  [
    'listWorkspaceFolder',
    (relay, signal) => relay.listWorkspaceFolder(target, '', signal),
  ],
  [
    'openWorkspaceFile',
    (relay, signal) => relay.openWorkspaceFile(target, 'a.txt', signal),
  ],
];

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'relay-'));
  socketPath = join(directory, 'relay.sock');
  sockets = new Set();
  seen = [];
  serverSshPort = null;
  const record = ({ method, url, headers }: IncomingMessage) =>
    seen.push({ route: `${method} ${url}`, headers });
  answer = (request, response) => {
    request.resume();
    request.once('end', () => response.writeHead(204).end());
  };
  upgrade = (_request, socket) => socket.destroy();
  server = createServer((request, response) => {
    record(request);
    answer(request, response);
  });
  server.on('upgrade', (request, socket: Socket, head) => {
    record(request);
    upgrade(request, socket, head);
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('error', () => undefined);
    socket.once('close', () => sockets.delete(socket));
  });
  server.listen(socketPath);
  await once(server, 'listening');

  logged = [];
  for (const level of ['debug', 'log', 'warn', 'error'] as const)
    vi.spyOn(Logger.prototype, level).mockImplementation(
      (...line: unknown[]) => void logged.push(line),
    );
});

afterEach(async () => {
  vi.restoreAllMocks();
  const closed = once(server, 'close');
  server.close();
  for (const socket of sockets) socket.destroy();
  await closed;
  await rm(directory, { recursive: true, force: true });
});

describe('the port of the server itself', () => {
  const askedFor = async (protocol?: RemoteDesktopProtocol) => {
    seen = [];
    await serviceAt(socketPath)
      .openRemote('server', 22, undefined, protocol)
      .catch(() => undefined);
    return seen.map(({ route }) => route);
  };
  const plain = 'GET /v1/remote/tcp?host=server&port=22';

  it('is never named while no administrator allows one', async () => {
    await expect(askedFor('ssh')).resolves.toEqual([plain]);
  });

  it('is named for SSH, and for nothing else', async () => {
    serverSshPort = 2222;
    await expect(askedFor('ssh')).resolves.toEqual([
      `${plain}&serverPort=2222`,
    ]);
    // A VNC console of libvirt listens on the server too. Without a protocol it is a guest.
    for (const protocol of ['vnc', 'rdp', undefined] as const)
      await expect(askedFor(protocol)).resolves.toEqual([plain]);
  });
});

describe('health', () => {
  it('is unavailable without a relay behind the socket', async () => {
    await expect(
      serviceAt(join(directory, 'missing.sock')).health(),
    ).resolves.toBe('unavailable');
  });

  it('gives up on a relay that does not answer', async () => {
    shortenTimers(2_000, 50);
    answer = () => undefined;
    await expect(serviceAt(socketPath).health()).resolves.toBe('unavailable');
  });

  it('passes on that its caller left', async () => {
    const left = new AbortController();
    answer = () => left.abort(new Error('left'));
    await expect(serviceAt(socketPath).health(left.signal)).rejects.toThrow(
      'left',
    );
  });
});

describe('without a relay', () => {
  it.each(calls)('%s fails with not_installed', async (_name, call) => {
    await expect(call(serviceAt(''))).rejects.toMatchObject({
      code: 'not_installed',
    });
  });
});

describe.each(calls)('%s', (_name, call) => {
  it.each([
    [403, 'target_refused'],
    [502, 'target_unreachable'],
    [504, 'timeout'],
    [503, 'busy'],
    [502, 'upstream_refused'],
    [404, 'not_found'],
  ])('passes on the refusal %i %s', async (status, code) => {
    refuseWith(status, JSON.stringify({ code }));
    const error = await failureOf(call(serviceAt(socketPath)));
    expect(error).toBeInstanceOf(StreamRelayError);
    expect(error).toMatchObject({ code });
  });

  it('ends its connection when the caller leaves', async () => {
    const left = new AbortController();
    const reason = new Error('left');
    const arrived = new Promise<Socket>((resolve) => {
      answer = (request) => resolve(request.socket);
      upgrade = (_request, socket) => {
        socket.once('end', () => socket.end());
        resolve(socket);
      };
    });
    const failure = failureOf(call(serviceAt(socketPath), left.signal));
    const socket = await arrived;
    socket.resume();
    left.abort(reason);
    await expect(failure).resolves.toBe(reason);
    if (!socket.destroyed) await closeOf(socket);
  });

  it('asks nothing for a caller that already left', async () => {
    const reason = new Error('left');
    await expect(
      call(serviceAt(socketPath), AbortSignal.abort(reason)),
    ).rejects.toBe(reason);
    expect(seen).toEqual([]);
  });

  it('keeps secrets and addresses out of errors and logs', async () => {
    const failures = [
      await failureOf(call(serviceAt(join(directory, 'missing.sock')))),
    ];
    for (const [status, body] of [
      [401, '{"message":"Unauthorized."}'],
      [502, '{"code":"target_unreachable"}'],
      [500, `${SECRET} ${SESSION_TOKEN}`],
    ] as const) {
      refuseWith(status, body);
      failures.push(await failureOf(call(serviceAt(socketPath))));
    }
    const written = inspect([failures, logged], {
      depth: null,
      showHidden: true,
    });
    for (const hidden of [
      SECRET,
      MASTER_TOKEN,
      SESSION_TOKEN,
      GUEST,
      WORKSPACE,
    ])
      expect(written).not.toContain(hidden);
  });
});

describe('a connection to a guest', () => {
  it('keeps the bytes that arrive before anyone listens', async () => {
    upgrade = (_request, socket) => {
      socket.write(`${SWITCHED}with the answer, `);
      setTimeout(() => socket.end('soon after'), 10);
    };
    const connection = await serviceAt(socketPath).openRdp(GUEST);
    await sleep(50);
    await expect(text(connection)).resolves.toBe('with the answer, soon after');
  });

  it('survives the end of the relay before anyone listens', async () => {
    upgrade = (_request, socket) => {
      socket.write(SWITCHED, () => socket.destroy());
    };
    const connection = await serviceAt(socketPath).openRdp(GUEST);
    connection.resume();
    if (!connection.destroyed) await closeOf(connection);
  });
});

describe('the stream of a workspace', () => {
  const accept = (onStream: (stream: WebSocket) => void) => {
    const streams = new WebSocketServer({ noServer: true });
    upgrade = (request, socket, head) => {
      // The first messages leave together with the answer to the handshake.
      socket.cork();
      streams.handleUpgrade(request, socket, head, onStream);
      socket.uncork();
    };
  };

  it('asks for the workspace with the session token', async () => {
    accept(() => undefined);
    const stream = await serviceAt(socketPath).openWorkspaceStream(
      WORKSPACE,
      SESSION_TOKEN,
    );
    expect(seen[0].route).toBe('GET /v1/workspaces/stream');
    expect(seen[0].headers).toMatchObject({
      'x-target-address': WORKSPACE,
      'x-session-token': SESSION_TOKEN,
    });
    expect(seen[0].headers).not.toHaveProperty('sec-websocket-extensions');
    stream.terminate();
  });
});

describe('an upload to a workspace', () => {
  it('takes a refusal that comes before the end of the body', async () => {
    refuseWith(503, '{"code":"busy"}');
    const body = new Readable({ read: () => undefined });
    body.push('first');
    await expect(
      serviceAt(socketPath).uploadToWorkspace(
        WORKSPACE,
        SESSION_TOKEN,
        'a.bin',
        body,
      ),
    ).rejects.toMatchObject({ code: 'busy' });
    expect(body.destroyed).toBe(false);
    body.destroy();
  });
});

describe('reading from a workspace', () => {
  const answerWith = (body: string | Buffer) => {
    answer = (_request, response) => response.end(body);
  };

  it('lists a folder with the master token', async () => {
    answerWith(
      JSON.stringify({
        status: 'ok',
        path: 'a b',
        entries: [
          { name: 'c', path: 'a b/c', is_dir: true, size: null, mtime: 'x' },
          { name: 'd', path: 'a b/d', is_dir: false, size: 3, mtime: 'y' },
        ],
      }),
    );
    await expect(
      serviceAt(socketPath).listWorkspaceFolder(target, 'a b'),
    ).resolves.toEqual([
      { name: 'c', isFolder: true, bytes: null, modified: 'x' },
      { name: 'd', isFolder: false, bytes: 3, modified: 'y' },
    ]);
    expect(seen).toEqual([
      {
        route: 'GET /v1/workspaces/files?path=a+b',
        headers: expect.objectContaining({
          'x-target-address': WORKSPACE,
          'x-session-token': MASTER_TOKEN,
        }),
      },
    ]);
  });

  it('refuses a listing that is none', async () => {
    answerWith('<html>');
    await expect(
      serviceAt(socketPath).listWorkspaceFolder(target, ''),
    ).rejects.toMatchObject({ code: 'upstream_refused' });
  });

  it('gives a picture whole, and none that never ends', async () => {
    const png = Buffer.from([0x89, 0x50, 0, 255]);
    answerWith(png);
    await expect(
      serviceAt(socketPath).screenshotOfWorkspace(target),
    ).resolves.toEqual(png);

    answer = (_request, response) => {
      const chunk = Buffer.alloc(1024 ** 2);
      const more = () => {
        while (!response.destroyed && response.write(chunk));
        response.once('drain', more);
      };
      more();
    };
    await expect(
      serviceAt(socketPath).screenshotOfWorkspace(target),
    ).rejects.toMatchObject({ code: 'upstream_refused' });
  });

  it('streams a file, and fails when the relay breaks off', async () => {
    answer = (_request, response) => {
      response.writeHead(200, { 'content-length': '8' });
      response.write('half');
      setTimeout(() => response.end('half'), 10);
    };
    const relay = serviceAt(socketPath);
    const file = await relay.openWorkspaceFile(target, 'a/b?.txt');
    expect(file.bytes).toBe(8);
    await expect(text(file.body)).resolves.toBe('halfhalf');
    expect(seen[0].route).toBe('GET /v1/workspaces/file?path=a%2Fb%3F.txt');

    answer = (_request, response) => {
      response.writeHead(200, { 'content-length': '8' });
      response.write('half', () => response.destroy());
    };
    const broken = await relay.openWorkspaceFile(target, 'a');
    await expect(text(broken.body)).rejects.toThrow();
  });
});
