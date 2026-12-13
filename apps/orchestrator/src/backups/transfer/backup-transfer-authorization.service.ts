import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { IncomingHttpHeaders } from 'node:http';
import { z } from 'zod';
import { orchestratorSecretHeader } from '@rebroid/core/access/headers';
import { getErrorMessage } from '../../common/error-message';

export type BackupTransferOperation = 'download' | 'upload' | 'setup-upload';

const identitySchema = z.object({
  userId: z.string().min(1).max(200),
  label: z.string().max(320),
});

export type BackupTransferIdentity = z.infer<typeof identitySchema>;

export interface BackupTransferCredentials {
  host: string;
  cookie: string;
}

const sessionCookie = /^(__Secure-)?next-auth\.session-token(?:\.\d+)?=/;

/**
 * The browser's session cookies and the public host nginx routed the
 * transfer for. Uploads must come from that origin; a download link opened
 * by the browser sends no Origin, but one that does must match.
 */
export const backupTransferCredentials = (
  headers: IncomingHttpHeaders,
  { requireOrigin }: { requireOrigin: boolean },
): BackupTransferCredentials | null => {
  const { host, origin } = headers;
  const cookie = headers.cookie
    ?.split(';')
    .map((part) => part.trim())
    .filter((part) => sessionCookie.test(part))
    .join('; ');
  if (!host || !cookie || !/^[a-z0-9.:[\]-]+$/i.test(host)) return null;
  if (!origin) return requireOrigin ? null : { host, cookie };
  try {
    if (origin !== new URL(`https://${host}`).origin) return null;
  } catch {
    return null;
  }
  return { host, cookie };
};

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

  private web(path: string) {
    return {
      url: new URL(path, this.config.getOrThrow<string>('app.webInternalUrl')),
      secret: this.config.getOrThrow<string>('app.sharedSecret'),
    };
  }

  async authorize(
    credentials: BackupTransferCredentials,
    operation: BackupTransferOperation,
    download?: BackupDownloadRequest,
    signal?: AbortSignal,
  ): Promise<BackupTransferIdentity | null> {
    try {
      const { url, secret } = this.web('/api/internal/backups/authorize');
      url.searchParams.set('operation', operation);
      if (download) {
        url.searchParams.set('file', download.fileName);
        url.searchParams.set('first', download.first ? '1' : '0');
      }
      const timeout = AbortSignal.timeout(5_000);
      const response = await fetch(url, {
        headers: {
          cookie: credentials.cookie,
          'x-forwarded-host': credentials.host,
          'x-forwarded-proto': 'https',
          [orchestratorSecretHeader]: secret,
        },
        redirect: 'error',
        cache: 'no-store',
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      if (response.ok) return identitySchema.parse(await response.json());
      await response.body?.cancel();
    } catch {
      // Never log the request or response, which can include account credentials.
    }
    return null;
  }

  /** Tells web that an authorized upload was stored, for its audit log. False when web did not record it. */
  async recordUpload(
    identity: BackupTransferIdentity,
    upload: { fileName: string; purpose: 'console' | 'setup' },
  ): Promise<boolean> {
    try {
      const { url, secret } = this.web('/api/internal/backups/uploaded');
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          [orchestratorSecretHeader]: secret,
        },
        body: JSON.stringify({ ...identity, ...upload }),
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(5_000),
      });
      await response.body?.cancel();
      if (response.ok) return true;
      this.logger.warn(
        `Web did not record the upload of ${upload.fileName} (HTTP ${response.status}).`,
      );
    } catch (error) {
      this.logger.warn(
        `Could not report the upload of ${upload.fileName} to web: ${getErrorMessage(error)}`,
      );
    }
    return false;
  }
}
