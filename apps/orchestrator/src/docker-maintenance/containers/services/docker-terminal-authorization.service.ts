import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { dockerTerminalAuthorizationHeaders } from '@rebroid/core/access/headers';
import { z } from 'zod';
import { requestWebInternal } from '../../../browser-access/ask-web-internal';
import { browserCredentials } from '../../../browser-access/browser-credentials';
import type { ConsoleAccessCheck } from '../../../console-sessions/console-session-monitor';

const identitySchema = z.object({
  userId: z.string().min(1).max(200),
  accountSessionId: z.uuid(),
});

export type DockerTerminalIdentity = z.infer<typeof identitySchema>;

export const terminalBrowserCredentials = browserCredentials;

@Injectable()
export class DockerTerminalAuthorizationService {
  constructor(private readonly config: ConfigService) {}

  /** Web records a refusal in its audit log when it is told which container was asked for. */
  async authorize(
    credentials: NonNullable<ReturnType<typeof terminalBrowserCredentials>>,
    signal?: AbortSignal,
    openingContainerId?: string,
  ): Promise<ConsoleAccessCheck> {
    const answer = await requestWebInternal(
      this.config,
      '/api/internal/docker-terminal/authorize',
      credentials,
      {
        signal,
        extraHeaders: openingContainerId
          ? {
              [dockerTerminalAuthorizationHeaders.container]:
                openingContainerId,
            }
          : undefined,
      },
    );
    if (answer.state !== 'answered') return answer;
    const identity = identitySchema.safeParse(answer.body);
    return identity.success
      ? { state: 'granted', identity: identity.data }
      : { state: 'refused' };
  }
}
