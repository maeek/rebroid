import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { vmConsoleAuthorizationHeaders } from '@rebroid/core/access/headers';
import { z } from 'zod';
import { askWebInternal } from '../../../browser-access/ask-web-internal';
import type { BrowserCredentials } from '../../../browser-access/browser-credentials';

const identitySchema = z.object({
  userId: z.string().min(1).max(200),
  accountSessionId: z.uuid(),
  capabilities: z.object({ control: z.boolean(), clipboard: z.boolean() }),
});

/** Who the web app says the browser is, and what its account may do with a console now. */
export type ConsoleIdentity = z.infer<typeof identitySchema>;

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

  /** The identity, or null when web refuses or cannot be reached. */
  async authorize(
    credentials: BrowserCredentials,
    target: ConsoleTarget,
    signal?: AbortSignal,
  ): Promise<ConsoleIdentity | null> {
    const body = await askWebInternal(
      this.config,
      consoleAuthorizePath,
      credentials,
      signal,
      {
        [vmConsoleAuthorizationHeaders.user]: target.userId,
        [vmConsoleAuthorizationHeaders.host]: target.hostId,
        [vmConsoleAuthorizationHeaders.machine]: target.uuid,
      },
    );
    const identity = identitySchema.safeParse(body);
    return identity.success ? identity.data : null;
  }
}
