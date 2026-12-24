import { HttpException, Logger } from '@nestjs/common';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { PassThrough } from 'node:stream';
import { getErrorMessage } from '../../common/error-message';
import {
  offeredProtocols,
  selkiesProtocol,
  ticketOfRequest,
  ticketOfUpgrade,
} from './workspace-stream-ticket';
import { streamTicketRefused, uploadTooLarge } from './workspace-stream-errors';
import type { WorkspaceStreamsService } from './workspace-streams.service';

/** The edge serves these below the stream origin only. */
export const workspaceStreamsPath = '/container-workspaces/streams';

const aliveEveryMs = 15_000;

interface StreamRoute {
  Params: { id: string };
}

const logger = new Logger('WorkspaceStreamRoutes');

const refuse = (reply: FastifyReply, error: unknown) => {
  if (error instanceof HttpException) {
    const statusCode = error.getStatus();
    return reply
      .code(statusCode)
      .send({ statusCode, ...(error.getResponse() as object) });
  }
  logger.error(`A container upload failed: ${getErrorMessage(error)}`);
  return reply.code(500).send({
    statusCode: 500,
    code: 'internal',
    message: 'The orchestrator could not complete the request.',
  });
};

/**
 * What the page on the stream origin asks of the orchestrator. That origin
 * shows what a container sends, so it counts for nothing here: only the ticket
 * says who asks and for what, and cookies are never read.
 */
export const registerWorkspaceStreamRoutes = async (
  fastify: FastifyInstance,
  streams: Pick<WorkspaceStreamsService, 'onEnd' | 'serve' | 'upload'>,
) => {
  await fastify.register(
    async (scope) => {
      // An upload is streamed, whatever type it says it has.
      scope.removeAllContentTypeParsers();
      scope.addContentTypeParser('*', (_request, payload, done) =>
        done(null, payload),
      );
      scope.addHook('onRequest', (_request, reply, done) => {
        reply.header('cache-control', 'no-store');
        done();
      });

      scope.get<StreamRoute>(
        '/:id/socket',
        {
          websocket: true,
          onRequest: ({ raw }, _reply, done) => {
            const offered = offeredProtocols(raw.headers);
            // The answer names the first protocol, which must not be the one with the ticket.
            if (offered.includes(selkiesProtocol))
              raw.headers['sec-websocket-protocol'] = [
                selkiesProtocol,
                ...offered.filter((protocol) => protocol !== selkiesProtocol),
              ].join(', ');
            done();
          },
        },
        (socket, { headers, params }) =>
          void streams.serve(
            socket,
            { ticket: ticketOfUpgrade(headers), workspaceId: params.id },
            headers.origin,
          ),
      );

      scope.get<StreamRoute>(
        '/:id/session',
        { exposeHeadRoute: false },
        ({ headers, params }, reply) => {
          const answer = new PassThrough();
          const stop = streams.onEnd(
            { ticket: ticketOfRequest(headers), workspaceId: params.id },
            (reason) => {
              clearInterval(alive);
              answer.end(reason);
            },
          );
          if (!stop) return refuse(reply, streamTicketRefused());
          const alive = setInterval(() => answer.write('\n'), aliveEveryMs);
          // Also when the browser leaves before the stream ends.
          answer.once('close', () => {
            clearInterval(alive);
            stop();
          });
          // Sends the headers now.
          answer.write('\n');
          return reply.type('text/plain; charset=utf-8').send(answer);
        },
      );

      scope.post<StreamRoute>('/:id/upload', async (request, reply) => {
        const { headers, params, raw } = request;
        const left = new AbortController();
        raw.once('close', () => {
          if (!raw.readableEnded)
            left.abort(new Error('The upload was interrupted.'));
        });
        const path = headers['x-upload-path'];
        try {
          // The Selkies client sends a larger file in slices, which would each
          // replace the one before.
          if (headers['x-upload-id'] !== undefined) throw uploadTooLarge();
          await streams.upload(
            { ticket: ticketOfRequest(headers), workspaceId: params.id },
            {
              path: typeof path === 'string' ? path : undefined,
              bytes: Number(headers['content-length'] ?? 0),
              body: raw,
              signal: left.signal,
            },
          );
        } catch (error) {
          if (left.signal.aborted) return reply.code(400).send();
          return refuse(reply, error);
        } finally {
          // What nobody read is dropped, so that the browser can read the answer.
          raw.resume();
        }
        return reply.code(204).send();
      });
    },
    { prefix: workspaceStreamsPath },
  );
};
