import websocket from '@fastify/websocket';
import Fastify from 'fastify';
import type { AddressInfo } from 'node:net';
import { websocketMaxPayload } from '../../common/websocket-frame-limit';
import type { HostAgentsPort } from '../contracts/host-agents.port';
import { registerHostAgentWebSocket } from '../host-agent-websocket';
import type { HostAgentsService } from '../host-agents.service';

/** Serves the WebSocket of agents on 127.0.0.1, as `main.ts` does. */
export const serveHostAgents = async (agents: HostAgentsPort, port = 0) => {
  const fastify = Fastify();
  await fastify.register(websocket, {
    options: { maxPayload: websocketMaxPayload },
  });
  registerHostAgentWebSocket(fastify, agents as HostAgentsService);
  await fastify.listen({ port, host: '127.0.0.1' });
  const bound = (fastify.server.address() as AddressInfo).port;
  return {
    port: bound,
    address: `http://127.0.0.1:${bound}`,
    close: () => fastify.close(),
  };
};
