import type { FastifyInstance, FastifyRequest } from 'fastify';
import { browserCredentials } from '../../browser-access/browser-credentials';
import { closeCodeOf } from '../../console-sessions/console-close-reasons';
import { remoteDesktopSessionsPath } from './remote-desktop-session';
import type {
  AdmittedRemoteDesktop,
  RefusedRemoteDesktop,
  RemoteDesktopSessionsService,
} from './remote-desktop-sessions.service';

/**
 * The browser's WebSocket of a session, admitted as the one of a virtual
 * machine's console: without same-origin credentials it answers 403 before the
 * upgrade, and everything else that is refused closes at once with `denied`,
 * so that ids cannot be probed.
 */
export const registerRemoteDesktopWebSocket = (
  fastify: FastifyInstance,
  sessions: Pick<RemoteDesktopSessionsService, 'admit' | 'connect' | 'release'>,
) => {
  const answers = new WeakMap<
    FastifyRequest,
    AdmittedRemoteDesktop | RefusedRemoteDesktop
  >();
  fastify.get<{ Params: { id: string } }>(
    `${remoteDesktopSessionsPath}/:id`,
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
