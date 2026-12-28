import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { remoteDesktopAuthorizationHeaders } from '@rebroid/core/access/headers';
import { remoteDesktopAccessSchema } from '@rebroid/core/contracts/remote-desktops';
import { requestWebInternal } from '../../browser-access/ask-web-internal';
import type { BrowserCredentials } from '../../browser-access/browser-credentials';
import type { ConsoleAccessCheck } from '../../console-sessions/console-session-monitor';
import { canSeeDesktop } from '../scope/caller';
import type { RemoteDesktopSessionData } from './remote-desktop-session';

export const remoteDesktopAuthorizePath =
  '/api/internal/remote-desktops/authorize';

/**
 * Asks the web app whether a browser may have a session. The WebSocket is on
 * the console's own origin, so the browser's cookie says who it is, and the
 * answer must name the account and the sign-in that the session was made for.
 */
@Injectable()
export class RemoteDesktopAccessClient {
  constructor(private readonly config: ConfigService) {}

  async check(
    session: Pick<
      RemoteDesktopSessionData,
      'accountSessionId' | 'desktopId' | 'ownerUserId' | 'userId'
    >,
    credentials: BrowserCredentials,
    signal?: AbortSignal,
  ): Promise<ConsoleAccessCheck> {
    const answer = await requestWebInternal(
      this.config,
      remoteDesktopAuthorizePath,
      credentials,
      {
        signal,
        extraHeaders: {
          [remoteDesktopAuthorizationHeaders.user]: session.userId,
          [remoteDesktopAuthorizationHeaders.accountSession]:
            session.accountSessionId,
          [remoteDesktopAuthorizationHeaders.desktop]: session.desktopId,
        },
      },
    );
    if (answer.state !== 'answered') return answer;
    const access = remoteDesktopAccessSchema.safeParse(answer.body);
    if (!access.success) return { state: 'refused' };
    const { userId, accountSessionId, open } = access.data;
    return open &&
      userId === session.userId &&
      accountSessionId === session.accountSessionId &&
      canSeeDesktop(access.data, session.ownerUserId)
      ? { state: 'granted', identity: { userId, accountSessionId } }
      : { state: 'refused' };
  }
}
