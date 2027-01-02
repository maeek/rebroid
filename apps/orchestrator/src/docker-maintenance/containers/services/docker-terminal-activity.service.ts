import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { getErrorMessage } from '../../../common/error-message';
import { reportToWeb } from '../../../common/report-to-web';

/** What the audit log keeps about a terminal. Never what was typed or shown in it. */
export interface RecordedTerminal {
  /** The same in the entries of one terminal. */
  terminalId: string;
  userId: string;
  /** The host of an agent. Left out for a container of Rebroid's own host. */
  hostId?: string;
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
  | 'unverified'
  | 'user';

type TerminalActivity =
  | { action: 'opened' }
  | { action: 'refused'; reason: TerminalEndReason }
  | { action: 'closed'; reason: TerminalEndReason; durationMs: number };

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
    await reportToWeb(this.config, '/api/internal/docker-terminal/activity', {
      ...terminal,
      ...activity,
      at: new Date().toISOString(),
    });
  }
}
