import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { workspaceAuthorizationHeaders } from '@rebroid/core/access/headers';
import { workspaceStreamAccessSchema } from '@rebroid/core/contracts/container-workspace-streams';
import { requestWebInternal } from '../../browser-access/ask-web-internal';
import type { ConsoleAccessCheck } from '../../console-sessions/console-session-monitor';
import type { StreamSessionData } from './workspace-stream-session';

export const workspaceAuthorizePath =
  '/api/internal/container-workspaces/authorize';

/**
 * Asks the web app whether the account of a stream may still have it. A page
 * of a screen has no cookies of Rebroid, so the question names the
 * account and its sign-in instead of passing a browser's credentials on.
 */
@Injectable()
export class WorkspaceStreamAccessClient {
  constructor(private readonly config: ConfigService) {}

  async check(
    session: Pick<
      StreamSessionData,
      'accountSessionId' | 'rights' | 'userId' | 'workspaceId'
    >,
    signal: AbortSignal,
  ): Promise<ConsoleAccessCheck> {
    const answer = await requestWebInternal(
      this.config,
      workspaceAuthorizePath,
      null,
      {
        signal,
        extraHeaders: {
          [workspaceAuthorizationHeaders.user]: session.userId,
          [workspaceAuthorizationHeaders.accountSession]:
            session.accountSessionId,
          [workspaceAuthorizationHeaders.workspace]: session.workspaceId,
        },
      },
    );
    if (answer.state !== 'answered') return answer;
    const access = workspaceStreamAccessSchema.safeParse(answer.body);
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
