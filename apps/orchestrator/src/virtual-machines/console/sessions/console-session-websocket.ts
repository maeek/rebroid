import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { browserCredentials } from '../../../browser-access/browser-credentials';
import {
  ConsoleSessionService,
  type AdmittedConsole,
} from './console-session.service';
import { consoleSessionsPath } from './console-session.store';

const sessionId = z.uuid();

/**
 * The browser's console WebSocket. Everything that is not an admitted session
 * answers 403 before the upgrade, whether the id is malformed, unknown,
 * expired, used or refused: ids cannot be probed.
 */
export const registerConsoleSessionWebSocket = (
  fastify: FastifyInstance,
  sessions: ConsoleSessionService,
) => {
  const admitted = new WeakMap<FastifyRequest, AdmittedConsole>();
  fastify.get<{ Params: { id: string } }>(
    `${consoleSessionsPath}/:id`,
    {
      websocket: true,
      preValidation: async (request, reply) => {
        const id = sessionId.safeParse(request.params.id);
        const credentials = browserCredentials(request.headers);
        if (!id.success || !credentials) return reply.code(403).send();
        const access = await sessions.admit(id.data, credentials);
        if (!access) return reply.code(403).send();
        admitted.set(request, access);
      },
    },
    (socket, request) => {
      const access = admitted.get(request);
      if (!access) {
        socket.close(1008, 'denied');
        return;
      }
      admitted.delete(request);
      void sessions.connect(socket, access);
    },
  );
};
