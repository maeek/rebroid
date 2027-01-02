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
import { createServer, type Server } from 'node:http';
import { duplexPair, Readable } from 'node:stream';
import { agentFailure } from '../testing/fake-workspace-agents';
import {
  openWorkspaceWorld,
  type WorkspaceWorld,
} from '../testing/workspace-world';
import { FakeStreamRelay } from './testing/fake-stream-relay';
import { WorkspaceScreens } from './workspace-screens.service';

vi.mock('node:timers/promises', () => ({
  setTimeout: vi.fn().mockResolvedValue(undefined),
}));

const lab = '6b3f0d2a-4c1e-4f7a-9a51-0c2d7e1f8a01';
const target = {
  workspaceId: '018f2d3c-4b5a-7c6d-8e9f-0a1b2c3d4e5f',
  hostId: lab,
  address: '10.213.0.18',
  masterToken: 'master',
};

let world: WorkspaceWorld;
let screens: WorkspaceScreens;
let selkies: Server;
let agent: ReturnType<WorkspaceWorld['addAgent']>;
/** What the workspace was asked, with the body. */
let asked: string[];

beforeAll(() => {
  Logger.overrideLogger(false);
});
beforeEach(async () => {
  world = await openWorkspaceWorld();
  agent = world.addAgent(lab);
  asked = [];
  selkies = createServer(async (request, response) => {
    const body = (await request.toArray()).join('');
    asked.push(`${request.method} ${request.url} ${body}`.trim());
    if (request.url?.endsWith('missing')) response.writeHead(404);
    response.end('answer');
  });
  agent.connect.mockImplementation(async () => {
    const [near, far] = duplexPair();
    selkies.emit('connection', far);
    return near;
  });
  // The relay of this server must not hear of any of it.
  screens = new WorkspaceScreens(
    new Proxy(new FakeStreamRelay(), {
      get: (_relay, name) => {
        throw new Error(`The relay was asked for ${String(name)}.`);
      },
    }),
    world.hosts,
  );
});
afterEach(async () => {
  selkies.close();
  await world.close();
});

describe('the screen of a workspace on the host of an agent', () => {
  it('is reached through the agent, by the workspace and not by an address', async () => {
    await screens.setTokens(target, { ticket: { role: 'viewer' } });
    await screens.upload(target, 'ticket', 'a.txt', Readable.from(['text']));
    const { body } = await screens.openFile(target, 'a.txt');
    expect((await body.toArray()).join('')).toBe('answer');
    expect(asked).toEqual([
      'POST /api/tokens {"ticket":{"role":"viewer","slot":null}}',
      'POST /api/upload text',
      'GET /api/files/a.txt',
    ]);
    expect(new Set(agent.connect.mock.calls.flat())).toEqual(
      new Set([target.workspaceId]),
    );
  });

  it.each([
    [
      'the agent is away',
      () => world.agents.disconnect(lab),
      'target_unreachable',
    ],
    [
      'the agent cannot connect',
      () => agent.connect.mockRejectedValue(agentFailure('not_found')),
      'target_unreachable',
    ],
    [
      'the agent does not answer',
      () => agent.connect.mockRejectedValue(new AgentLinkError('timeout')),
      'timeout',
    ],
  ])('fails as through the relay when %s', async (_why, change, code) => {
    change();
    await expect(screens.setTokens(target, {})).rejects.toMatchObject({
      name: 'StreamRelayError',
      code,
    });
  });

  it('says that a file is missing', async () => {
    await expect(screens.openFile(target, 'missing')).rejects.toMatchObject({
      code: 'not_found',
    });
  });

  it('takes no more than its share of the connections of an agent', async () => {
    const held = await Promise.all(
      Array.from({ length: 24 }, () =>
        world.hosts
          .remote(lab)
          .connect(target.workspaceId, new AbortController().signal),
      ),
    );
    await expect(screens.setTokens(target, {})).rejects.toMatchObject({
      code: 'busy',
    });
    held[0].destroy();
    await vi.waitFor(() => screens.setTokens(target, {}));
  });
});
