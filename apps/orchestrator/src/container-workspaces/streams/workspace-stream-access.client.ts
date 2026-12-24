import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  orchestratorSecretHeader,
  workspaceAuthorizationHeaders,
} from '@rebroid/core/access/headers';
import { workspaceStreamAccessSchema } from '@rebroid/core/contracts/container-workspace-streams';
import type { ConsoleAccessCheck } from '../../console-sessions/console-session-monitor';
import type { StreamSessionData } from './workspace-stream-session';

export const workspaceAuthorizePath =
  '/api/internal/container-workspaces/authorize';

const timeoutMs = 2_000;

const jsonOf = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

/**
 * Asks the web app whether the account of a stream may still have it. A page
 * on the stream origin has no cookies of Rebroid, so the question names the
 * account and its sign-in instead of passing a browser's credentials on.
 */
@Injectable()
export class WorkspaceStreamAccessClient {
  constructor(private readonly config: ConfigService) {}

  /** Nothing is logged: the request has the service secret. */
  async check(
    session: Pick<
      StreamSessionData,
      'accountSessionId' | 'rights' | 'userId' | 'workspaceId'
    >,
    signal: AbortSignal,
  ): Promise<ConsoleAccessCheck> {
    const url = new URL(
      workspaceAuthorizePath,
      this.config.getOrThrow<string>('app.webInternalUrl'),
    );
    let status: number;
    let text: string;
    try {
      const response = await fetch(url, {
        headers: {
          [orchestratorSecretHeader]:
            this.config.getOrThrow<string>('app.sharedSecret'),
          [workspaceAuthorizationHeaders.user]: session.userId,
          [workspaceAuthorizationHeaders.accountSession]:
            session.accountSessionId,
          [workspaceAuthorizationHeaders.workspace]: session.workspaceId,
        },
        // Not followed; `error` would make a redirect look like a network error.
        redirect: 'manual',
        cache: 'no-store',
        signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
      });
      status = response.status;
      text = await response.text();
    } catch {
      return { state: 'unreachable' };
    }
    if (status >= 500) return { state: 'unreachable' };
    if (status !== 200) return { state: 'refused' };
    const access = workspaceStreamAccessSchema.safeParse(jsonOf(text));
    if (!access.success) return { state: 'refused' };
    const { userId, accountSessionId, rights } = access.data;
    const isSame =
      userId === session.userId &&
      accountSessionId === session.accountSessionId;
    const lostControl = session.rights.control && !rights.control;
    return isSame && !lostControl
      ? { state: 'granted', identity: { userId, accountSessionId } }
      : { state: 'refused' };
  }
}
