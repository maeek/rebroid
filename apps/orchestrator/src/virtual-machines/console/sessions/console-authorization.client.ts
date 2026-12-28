import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { vmConsoleAuthorizationHeaders } from '@rebroid/core/access/headers';
import { z } from 'zod';
import { requestWebInternal } from '../../../browser-access/ask-web-internal';
import type { BrowserCredentials } from '../../../browser-access/browser-credentials';

const identitySchema = z.object({
  userId: z.string().min(1).max(200),
  accountSessionId: z.uuid(),
  capabilities: z.object({ control: z.boolean(), clipboard: z.boolean() }),
});

/** Who the web app says the browser is, and what its account may do with a console now. */
export type ConsoleIdentity = z.infer<typeof identitySchema>;

/** `unreachable` says nothing about the browser's rights: the web app did not answer. */
export type ConsoleAuthorization =
  | { state: 'granted'; identity: ConsoleIdentity }
  | { state: 'refused' }
  | { state: 'unreachable' };

export const consoleAuthorizePath = '/api/internal/vm-console/authorize';

/** What a console is authorized for: its user and machine. */
export interface ConsoleTarget {
  userId: string;
  hostId: string;
  uuid: string;
}

/** Asks the web app whether a browser's session may use a console. */
@Injectable()
export class ConsoleAuthorizationClient {
  constructor(private readonly config: ConfigService) {}

  async authorize(
    credentials: BrowserCredentials,
    target: ConsoleTarget,
    signal?: AbortSignal,
  ): Promise<ConsoleAuthorization> {
    const answer = await requestWebInternal(
      this.config,
      consoleAuthorizePath,
      credentials,
      {
        signal,
        extraHeaders: {
          [vmConsoleAuthorizationHeaders.user]: target.userId,
          [vmConsoleAuthorizationHeaders.host]: target.hostId,
          [vmConsoleAuthorizationHeaders.machine]: target.uuid,
        },
      },
    );
    if (answer.state !== 'answered') return answer;
    const identity = identitySchema.safeParse(answer.body);
    return identity.success
      ? { state: 'granted', identity: identity.data }
      : { state: 'refused' };
  }
}
