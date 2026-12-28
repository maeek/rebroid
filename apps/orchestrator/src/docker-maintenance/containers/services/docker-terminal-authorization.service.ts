import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { dockerTerminalAuthorizationHeaders } from '@rebroid/core/access/headers';
import { z } from 'zod';
import { askWebInternal } from '../../../browser-access/ask-web-internal';
import { browserCredentials } from '../../../browser-access/browser-credentials';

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
  ): Promise<DockerTerminalIdentity | null> {
    const body = await askWebInternal(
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
    const identity = identitySchema.safeParse(body);
    if (identity.success) return identity.data;
    return null;
  }
}
