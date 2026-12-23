import type { FastifyInstance, FastifyRequest } from 'fastify';
import { browserCredentials } from '../../../browser-access/browser-credentials';
import { closeCodeOf } from '../../../console-sessions/console-close-reasons';
import { consoleSessionsPath } from './console-session';
import {
  ConsoleSessionService,
  type AdmittedConsole,
  type RefusedConsole,
} from './console-session.service';

/**
 * The browser's console WebSocket. A request without same-origin credentials
 * answers 403 before the upgrade. Everything else is upgraded, because a
 * browser reads a close reason but not an HTTP status, and a session that is
 * not admitted closes at once: `denied` whether the id is malformed, unknown,
 * expired, used or refused, so ids cannot be probed.
 */
export const registerConsoleSessionWebSocket = (
  fastify: FastifyInstance,
  sessions: ConsoleSessionService,
) => {
  const answers = new WeakMap<
    FastifyRequest,
    AdmittedConsole | RefusedConsole
  >();
  fastify.get<{ Params: { id: string } }>(
    `${consoleSessionsPath}/:id`,
    {
      websocket: true,
      preValidation: async (request, reply) => {
        const credentials = browserCredentials(request.headers);
        if (!credentials) return reply.code(403).send();
        // The WebSocket handler below never runs for a plain request.
        if (!request.ws) return reply.code(404).send();
        const answer = await sessions.admit(request.params.id, credentials);
        answers.set(request, answer);
        if ('refused' in answer) return;
        // Nor does it run for a browser that has left by now.
        const browser = request.raw.socket;
        const release = () => {
          if (answers.delete(request)) sessions.release(answer.session);
        };
        if (browser.destroyed) release();
        else browser.once('close', release);
      },
    },
    (socket, request) => {
      const answer = answers.get(request) ?? { refused: 'denied' };
      answers.delete(request);
      if ('refused' in answer) {
        socket.close(closeCodeOf(answer.refused), answer.refused);
        return;
      }
      void sessions.connect(socket, answer);
    },
  );
};
