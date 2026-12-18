import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { IncomingHttpHeaders } from 'node:http';
import { z } from 'zod';
import { orchestratorSecretHeader } from '@rebroid/core/access/headers';
import { getErrorMessage } from '../../common/error-message';

const identitySchema = z.object({
  userId: z.string().min(1).max(200),
  label: z.string().max(320),
});

export type VolumeUploadIdentity = z.infer<typeof identitySchema>;

export interface VolumeUploadCredentials {
  host: string;
  cookie: string;
}

const sessionCookie = /^(__Secure-)?next-auth\.session-token(?:\.\d+)?=/;

/**
 * The browser's session cookies and the public host nginx routed the upload
 * for. An upload must come from that origin.
 */
export const volumeUploadCredentials = (
  headers: IncomingHttpHeaders,
): VolumeUploadCredentials | null => {
  const { host, origin } = headers;
  const cookie = headers.cookie
    ?.split(';')
    .map((part) => part.trim())
    .filter((part) => sessionCookie.test(part))
    .join('; ');
  if (!host || !cookie || !origin || !/^[a-z0-9.:[\]-]+$/i.test(host)) {
    return null;
  }
  try {
    if (origin !== new URL(`https://${host}`).origin) return null;
  } catch {
    return null;
  }
  return { host, cookie };
};

/** What web audits about an upload this service reports. */
export interface VolumeUploadReport {
  hostId: string;
  poolUuid: string;
  name: string;
  sizeBytes: number;
  outcome: 'success' | 'failure';
}

/**
 * Asks web whether the browser session may upload a volume image: a platform
 * administrator with the virtual machines feature on. Web audits the upload
 * once this service reports how it ended.
 */
@Injectable()
export class VolumeUploadAuthorizationService {
  private readonly logger = new Logger(VolumeUploadAuthorizationService.name);

  constructor(private readonly config: ConfigService) {}

  private web(path: string) {
    return {
      url: new URL(path, this.config.getOrThrow<string>('app.webInternalUrl')),
      secret: this.config.getOrThrow<string>('app.sharedSecret'),
    };
  }

  async authorize(
    credentials: VolumeUploadCredentials,
    signal?: AbortSignal,
  ): Promise<VolumeUploadIdentity | null> {
    try {
      const { url, secret } = this.web(
        '/api/internal/virtual-machines/volume-upload/authorize',
      );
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

  /** Tells web how an authorized upload ended, for its audit log. False when web did not record it. */
  async record(
    identity: VolumeUploadIdentity,
    report: VolumeUploadReport,
  ): Promise<boolean> {
    try {
      const { url, secret } = this.web(
        '/api/internal/virtual-machines/volume-upload/uploaded',
      );
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          [orchestratorSecretHeader]: secret,
        },
        body: JSON.stringify({ ...identity, ...report }),
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(5_000),
      });
      await response.body?.cancel();
      if (response.ok) return true;
      this.logger.warn(
        `Web did not record the upload of ${report.name} (HTTP ${response.status}).`,
      );
    } catch (error) {
      this.logger.warn(
        `Could not report the upload of ${report.name} to web: ${getErrorMessage(error)}`,
      );
    }
    return false;
  }
}
