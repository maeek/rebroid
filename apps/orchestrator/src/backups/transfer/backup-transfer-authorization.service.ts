import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { z } from 'zod';
import { askWebInternal } from '../../browser-access/ask-web-internal';
import type { BrowserCredentials } from '../../browser-access/browser-credentials';
import { getErrorMessage } from '../../common/error-message';
import { reportToWeb } from '../../common/report-to-web';

export type BackupTransferOperation = 'download' | 'upload' | 'setup-upload';

const identitySchema = z.object({
  userId: z.string().min(1).max(200),
  label: z.string().max(320),
});

export type BackupTransferIdentity = z.infer<typeof identitySchema>;

/** A download request, and whether it starts the download rather than resuming it. */
export interface BackupDownloadRequest {
  fileName: string;
  first: boolean;
}

/**
 * Asks web whether the browser session may transfer backups. Web answers
 * for platform administrators, or for `setup-upload` the initial
 * administrator during setup. Web audits a download when its first request
 * is authorized, and an upload once this service reports it stored.
 */
@Injectable()
export class BackupTransferAuthorizationService {
  private readonly logger = new Logger(BackupTransferAuthorizationService.name);

  constructor(private readonly config: ConfigService) {}

  async authorize(
    credentials: BrowserCredentials,
    operation: BackupTransferOperation,
    download?: BackupDownloadRequest,
    signal?: AbortSignal,
  ): Promise<BackupTransferIdentity | null> {
    const query = new URLSearchParams({
      operation,
      ...(download && {
        file: download.fileName,
        first: download.first ? '1' : '0',
      }),
    });
    const answer = await askWebInternal(
      this.config,
      `/api/internal/backups/authorize?${query}`,
      credentials,
      { signal, timeoutMs: 5_000 },
    );
    return identitySchema.safeParse(answer).data ?? null;
  }

  /** Tells web that an authorized upload was stored, for its audit log. False when web did not record it. */
  async recordUpload(
    identity: BackupTransferIdentity,
    upload: { fileName: string; purpose: 'console' | 'setup' },
  ): Promise<boolean> {
    try {
      await reportToWeb(this.config, '/api/internal/backups/uploaded', {
        ...identity,
        ...upload,
      });
      return true;
    } catch (error) {
      this.logger.warn(
        `Could not report the upload of ${upload.fileName} to web: ${getErrorMessage(error)}`,
      );
      return false;
    }
  }
}
