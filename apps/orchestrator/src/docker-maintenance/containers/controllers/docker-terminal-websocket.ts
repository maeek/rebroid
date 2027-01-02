import {
  containerUserPattern,
  maxContainerUserLength,
} from '@rebroid/core/contracts/docker-values';
import { LOCAL_ENGINE_HOST } from '@rebroid/engine-adapter/contracts';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { dockerHostId } from '../../hosts/docker-host-id';
import {
  DockerTerminalAuthorizationService,
  terminalBrowserCredentials,
  type DockerTerminalIdentity,
} from '../services/docker-terminal-authorization.service';
import { DockerTerminalSessionService } from '../services/docker-terminal-session.service';

const containerId = z.string().regex(/^[a-f0-9]{64}$/);
const targetQuery = z.strictObject({
  hostId: dockerHostId.default(LOCAL_ENGINE_HOST),
  startedAt: z.iso.datetime({ offset: true }),
  user: z
    .string()
    .max(maxContainerUserLength)
    .regex(containerUserPattern)
    .optional(),
});

export const registerDockerTerminalWebSocket = (
  fastify: FastifyInstance,
  authorization: DockerTerminalAuthorizationService,
  sessions: DockerTerminalSessionService,
) => {
  const admitted = new WeakMap<
    FastifyRequest,
    {
      target: z.infer<typeof targetQuery> & { containerId: string };
      credentials: NonNullable<ReturnType<typeof terminalBrowserCredentials>>;
      identity: DockerTerminalIdentity;
    }
  >();
  fastify.get<{ Params: { id: string } }>(
    '/terminal/docker/containers/:id',
    {
      websocket: true,
      preValidation: async (request, reply) => {
        const id = containerId.safeParse(request.params.id);
        const query = targetQuery.safeParse(request.query);
        const credentials = terminalBrowserCredentials(request.headers);
        if (!id.success || !query.success) return reply.code(400).send();
        if (!credentials) return reply.code(403).send();
        const access = await authorization.authorize(
          credentials,
          undefined,
          id.data,
        );
        // Opening needs an answer. Only an open terminal waits for one.
        if (access.state !== 'granted') return reply.code(403).send();
        admitted.set(request, {
          target: { ...query.data, containerId: id.data },
          credentials,
          identity: access.identity,
        });
      },
    },
    (socket, request) => {
      const access = admitted.get(request);
      if (!access) {
        socket.close(1008, 'Terminal access denied.');
        return;
      }
      admitted.delete(request);
      void sessions.connect(socket, access.target, access.identity, (signal) =>
        authorization.authorize(access.credentials, signal),
      );
    },
  );
};
