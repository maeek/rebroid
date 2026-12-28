import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { z } from 'zod';
import { askWebInternal } from '../../browser-access/ask-web-internal';
import type { BrowserCredentials } from '../../browser-access/browser-credentials';
import { getErrorMessage } from '../../common/error-message';
import { reportToWeb } from '../../common/report-to-web';

const identitySchema = z.object({
  userId: z.string().min(1).max(200),
  label: z.string().max(320),
});

export type VolumeUploadIdentity = z.infer<typeof identitySchema>;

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

  async authorize(
    credentials: BrowserCredentials,
    signal?: AbortSignal,
  ): Promise<VolumeUploadIdentity | null> {
    const answer = await askWebInternal(
      this.config,
      '/api/internal/virtual-machines/volume-upload/authorize',
      credentials,
      { signal, timeoutMs: 5_000 },
    );
    return identitySchema.safeParse(answer).data ?? null;
  }

  /** Tells web how an authorized upload ended, for its audit log. False when web did not record it. */
  async record(
    identity: VolumeUploadIdentity,
    report: VolumeUploadReport,
  ): Promise<boolean> {
    try {
      await reportToWeb(
        this.config,
        '/api/internal/virtual-machines/volume-upload/uploaded',
        { ...identity, ...report },
      );
      return true;
    } catch (error) {
      this.logger.warn(
        `Could not report the upload of ${report.name} to web: ${getErrorMessage(error)}`,
      );
      return false;
    }
  }
}
