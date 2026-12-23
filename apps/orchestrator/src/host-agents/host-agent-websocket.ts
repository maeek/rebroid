import { AGENT_PATH } from '@rebroid/agent-protocol';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { isIP } from 'node:net';
import type { HostAgentsService } from './host-agents.service';

/** The edge names the client in `X-Real-IP`. Without the edge the connection does. */
const clientAddress = (request: FastifyRequest): string => {
  const named = request.headers['x-real-ip'];
  if (typeof named === 'string' && isIP(named)) return named;
  // An IPv4 address of a dual-stack socket has an IPv6 prefix.
  return (request.raw.socket.remoteAddress ?? '').replace(/^::ffff:/, '');
};

/**
 * The WebSocket of agents. It asks for no credentials: the agent's TLS runs
 * inside it, and the certificates there decide who is let in. Without a host
 * that waits for an agent there is nothing here.
 */
export const registerHostAgentWebSocket = (
  fastify: FastifyInstance,
  agents: Pick<HostAgentsService, 'takesAgents' | 'receive'>,
) => {
  fastify.get(
    AGENT_PATH,
    {
      websocket: true,
      preValidation: async (request, reply) => {
        if (!request.ws || !agents.takesAgents) return reply.code(404).send();
      },
    },
    (webSocket, request) => agents.receive(webSocket, clientAddress(request)),
  );
};
