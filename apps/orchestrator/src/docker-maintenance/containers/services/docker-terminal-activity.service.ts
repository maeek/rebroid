import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { orchestratorSecretHeader } from '@rebroid/core/access/headers';
import { getErrorMessage } from '../../../common/error-message';

/** What the audit log keeps about a terminal. Never what was typed or shown in it. */
export interface RecordedTerminal {
  /** The same in the entries of one terminal. */
  terminalId: string;
  userId: string;
  containerId: string;
  /** Unknown until the container was found. */
  containerName?: string;
  /** The account of the shell, when one was chosen. */
  containerUser?: string;
}

/** Why a terminal was refused or closed. Web takes only these: `terminal-activity.ts` there has the same list. */
export type TerminalEndReason =
  | 'busy'
  | 'cleanup_failed'
  | 'disconnected'
  | 'failed'
  | 'feature_off'
  | 'idle_timeout'
  | 'limit'
  | 'not_ready'
  | 'not_recorded'
  | 'protocol_error'
  | 'revoked'
  | 'runtime_changed'
  | 'session_timeout'
  | 'setup_timeout'
  | 'shell'
  | 'shell_exited'
  | 'shutdown'
  | 'unavailable'
  | 'user';

type TerminalActivity =
  | { action: 'opened' }
  | { action: 'refused'; reason: TerminalEndReason }
  | { action: 'closed'; reason: TerminalEndReason; durationMs: number };

const webActivityTimeoutMs = 5_000;

/** Tells web about container terminals, for its audit log. */
@Injectable()
export class DockerTerminalActivityService {
  private readonly logger = new Logger(DockerTerminalActivityService.name);

  constructor(private readonly config: ConfigService) {}

  /** Resolves once web stored the entry. Throws when it did not, or did not say so. */
  async opened(terminal: RecordedTerminal) {
    await this.send(terminal, { action: 'opened' });
  }

  async refused(terminal: RecordedTerminal, reason: TerminalEndReason) {
    await this.sendOrLog(terminal, { action: 'refused', reason });
  }

  async closed(
    terminal: RecordedTerminal,
    reason: TerminalEndReason,
    durationMs: number,
  ) {
    await this.sendOrLog(terminal, {
      action: 'closed',
      reason,
      durationMs: Math.round(durationMs),
    });
  }

  private async sendOrLog(
    terminal: RecordedTerminal,
    activity: TerminalActivity,
  ) {
    try {
      await this.send(terminal, activity);
    } catch (error) {
      this.logger.warn(
        `Could not report the ${activity.action} terminal ${terminal.terminalId} to web: ${getErrorMessage(error)}`,
      );
    }
  }

  private async send(terminal: RecordedTerminal, activity: TerminalActivity) {
    const base = this.config.getOrThrow<string>('app.webInternalUrl');
    const secret = this.config.getOrThrow<string>('app.sharedSecret');
    const response = await fetch(
      new URL('/api/internal/docker-terminal/activity', base),
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          [orchestratorSecretHeader]: secret,
        },
        body: JSON.stringify({
          ...terminal,
          ...activity,
          at: new Date().toISOString(),
        }),
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(webActivityTimeoutMs),
      },
    );
    await response.body?.cancel();
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
  }
}
