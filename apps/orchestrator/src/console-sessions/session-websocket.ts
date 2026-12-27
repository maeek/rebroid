import type { WebSocket } from '@fastify/websocket';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { closeCodeOf } from './console-close-reasons';

/** Why a browser was not admitted, as its close reason. */
export interface RefusedSession {
  refused: 'denied' | 'unverified';
}

/** What the WebSocket needs of the sessions of a machine kind. */
interface SocketSessions<
  Credentials,
  Session,
  Admitted extends { session: Session },
> {
  admit(
    id: string,
    credentials: Credentials,
  ): Promise<Admitted | RefusedSession>;
  /** Forgets a session that was admitted and will not be connected. */
  release(session: Session): void;
  /** Serves the socket until the session ends. Never rejects. */
  connect(socket: WebSocket, admitted: Admitted): Promise<void>;
}

/**
 * The browser's WebSocket of a session, at `path/:id`. A request without
 * same-origin credentials answers 403 before the upgrade. Everything else is
 * upgraded, because a browser reads a close reason but not an HTTP status, and
 * a session that is not admitted closes at once: `denied` whether the id is
 * malformed, unknown, expired, used or refused, so ids cannot be probed.
 */
export const registerSessionWebSocket = <
  Credentials,
  Session,
  Admitted extends { session: Session },
>(
  fastify: FastifyInstance,
  path: string,
  readCredentials: (headers: FastifyRequest['headers']) => Credentials | null,
  sessions: SocketSessions<Credentials, Session, Admitted>,
) => {
  const answers = new WeakMap<FastifyRequest, Admitted | RefusedSession>();
  fastify.get<{ Params: { id: string } }>(
    `${path}/:id`,
    {
      websocket: true,
      preValidation: async (request, reply) => {
        const credentials = readCredentials(request.headers);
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
      const answer: Admitted | RefusedSession = answers.get(request) ?? {
        refused: 'denied',
      };
      answers.delete(request);
      if ('refused' in answer) {
        socket.close(closeCodeOf(answer.refused), answer.refused);
        return;
      }
      void sessions.connect(socket, answer);
    },
  );
};
