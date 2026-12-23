import {
  Inject,
  Injectable,
  OnApplicationBootstrap,
  Optional,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import type { DisplaySidecarApiSchemas } from '@rebroid/display-sidecar-contracts';
import { setTimeout as delay } from 'node:timers/promises';
import {
  displaySidecarJsonHeaders,
  displaySidecarUrl,
} from '../../../common/display-sidecar-request';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import { OperationDeadline } from '../../../common/operation-deadline';
import {
  isRequestRejection,
  RequestRejectedError,
} from '../../../common/errors/request-rejected.error';
import type { DockerOperationOptions } from '../../contracts/docker-operation-options';
import {
  ANDROID_FEATURE,
  type FeatureFlagKey,
} from '../../../feature-flags/feature-flag.registry';
import { FeatureFlagsService } from '../../../feature-flags/feature-flags.service';
import {
  InvalidResponseBodyError,
  readBoundedJsonResponse,
} from '../../../common/bounded-json-response';
import { ResponseBodyLimitError } from '../../../common/bounded-response-body';
import type { SidecarFeatureSyncPort } from '../../contracts/sidecar-feature-sync.port';
import {
  RUNTIME_LOG_LEVEL,
  type RuntimeLogLevelPort,
} from '../../../logging/contracts/runtime-log-level.port';

const describeHealthProbeFailure = (error: unknown) => {
  if (!(error instanceof Error)) return 'Health check failed.';
  if (error.name === 'TimeoutError') return 'Health check timed out.';
  const cause = error.cause;
  const failures = cause instanceof AggregateError ? cause.errors : [cause];
  const codes = failures.flatMap((failure: unknown) =>
    failure instanceof Error && 'code' in failure ? [failure.code] : [],
  );
  if (codes.includes('ENOTFOUND') || codes.includes('EAI_AGAIN')) {
    return 'Sidecar hostname could not be resolved.';
  }
  if (codes.includes('ECONNREFUSED')) return 'Connection was refused.';
  if (
    codes.includes('ETIMEDOUT') ||
    codes.includes('UND_ERR_CONNECT_TIMEOUT')
  ) {
    return 'Health check timed out.';
  }
  if (codes.includes('ECONNRESET') || codes.includes('UND_ERR_SOCKET')) {
    return 'Connection closed during the health check.';
  }
  return 'Health check could not connect.';
};

/** Session inventories are the largest replies; a few thousand sessions fit. */
const DISPLAY_SIDECAR_MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

type DisplaySidecarSession =
  DisplaySidecarApiSchemas['DisplaySessionInventoryItemDto'];
type DisplaySidecarSessionListResponse =
  DisplaySidecarApiSchemas['DisplaySessionInventoryDto'];

@Injectable()
export class DockerSidecarApiService
  implements
    SidecarFeatureSyncPort,
    OnModuleInit,
    OnApplicationBootstrap,
    OnModuleDestroy
{
  private unsubscribeFeatures?: () => void;
  private unsubscribeLogLevel?: () => void;
  private reporting = false;

  constructor(
    private readonly config: ConfigService,
    private readonly engine: DockerEngineService,
    private readonly features: FeatureFlagsService,
    @Optional()
    @Inject(RUNTIME_LOG_LEVEL)
    private readonly logLevel?: RuntimeLogLevelPort,
  ) {}

  onModuleInit() {
    this.unsubscribeFeatures = this.features.subscribe(() => {
      // What it reports itself changes nothing it pushes.
      if (this.reporting || !this.isNeeded()) return;
      void this.synchronizeFeatures().catch(() => undefined);
    });
    this.unsubscribeLogLevel = this.logLevel?.subscribe(
      'display-sidecar',
      () => {
        void this.synchronizeFeatures().catch(() => undefined);
      },
    );
  }

  onApplicationBootstrap() {
    void this.reconcileFeatures();
  }

  onModuleDestroy() {
    this.unsubscribeFeatures?.();
    this.unsubscribeLogLevel?.();
  }

  /**
   * Pushes display feature state to a reachable sidecar. Covers a sidecar that
   * was already running when the orchestrator started and one that restarted
   * on its own and lost its snapshot. An unreachable sidecar stays pending.
   * Does nothing while Android is off: the sidecar may not be installed then,
   * and turning Android on pushes the current state.
   */
  @Cron('*/15 * * * * *', {
    name: 'display-sidecar-features',
    waitForCompletion: true,
  })
  async reconcileFeatures() {
    if (!this.isNeeded()) return;
    if (await this.probeHealth()) return;
    await this.synchronizeFeatures().catch(() => undefined);
  }

  /** Only Android uses the sidecar, and Android needs an engine. */
  private isNeeded() {
    return (
      this.features.isInstalled('feature.docker') &&
      this.features.isEnabled(ANDROID_FEATURE)
    );
  }

  async listDisplaySessions() {
    const response = await this.request<unknown>('/sessions/inventory').catch(
      (error: unknown) => {
        if (!isRequestRejection(error, 'conflict')) throw error;
        throw new RequestRejectedError(
          'upstream_invalid',
          error.message,
          'display_sidecar_unavailable',
          { cause: error },
        );
      },
    );
    if (
      !response ||
      typeof response !== 'object' ||
      !Array.isArray((response as DisplaySidecarSessionListResponse).items) ||
      !(response as DisplaySidecarSessionListResponse).items.every((session) =>
        this.isDisplaySession(session),
      )
    ) {
      throw new RequestRejectedError(
        'upstream_invalid',
        'Display sidecar returned a malformed session list.',
        'display_sidecar_invalid_response',
      );
    }
    return (response as DisplaySidecarSessionListResponse).items.map(
      (session) => this.toAdminDisplaySession(session),
    );
  }

  async revokeDisplaySessions(ownerUserIds: readonly string[]) {
    const response = await this.request<
      Partial<DisplaySidecarApiSchemas['DisplaySessionRevocationDto']>
    >('/sessions/revoke', {
      method: 'POST',
      body: JSON.stringify({ ownerUserIds }),
    });
    const released = response?.released;
    if (
      typeof released !== 'number' ||
      !Number.isSafeInteger(released) ||
      released < 0
    ) {
      throw new RequestRejectedError(
        'upstream_invalid',
        'Display sidecar returned an invalid revocation acknowledgement.',
        'display_sidecar_invalid_response',
      );
    }
    return { released };
  }

  async releaseDisplaySession(id: string) {
    const session = await this.request<unknown>(
      `/sessions/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
    );
    if (!this.isDisplaySession(session)) {
      throw new RequestRejectedError(
        'conflict',
        'Display sidecar returned a malformed session.',
        'display_sidecar_invalid_response',
      );
    }
    return this.toAdminDisplaySession(session);
  }

  async waitForReady(timeoutMs = 10_000, options?: DockerOperationOptions) {
    const deadline = new OperationDeadline(
      Math.min(timeoutMs, options?.deadline?.remainingMs() ?? timeoutMs),
    );
    const readiness = { deadline, signal: options?.signal };
    let lastError = 'Display sidecar API did not respond.';

    while (deadline.remainingMs() > 0) {
      options?.signal?.throwIfAborted();
      const error = await this.probeHealth(readiness);
      options?.signal?.throwIfAborted();
      options?.deadline?.throwIfExpired();
      if (!error) {
        try {
          await this.synchronizeFeatures(readiness);
          return;
        } catch (syncError) {
          options?.signal?.throwIfAborted();
          options?.deadline?.throwIfExpired();
          lastError = this.engine.errorMessage(syncError);
        }
      } else {
        lastError = error;
      }
      await delay(Math.min(250, deadline.remainingMs()), undefined, {
        signal: options?.signal,
      });
    }

    options?.signal?.throwIfAborted();
    options?.deadline?.throwIfExpired();
    throw new RequestRejectedError(
      'conflict',
      `Display sidecar API did not become ready: ${lastError}`,
    );
  }

  async synchronizeFeatures(options?: DockerOperationOptions) {
    const manifest = this.features.getManifest();
    const displayFeatures = manifest.features.filter(
      ({ owner }) => owner === 'display',
    );
    try {
      await this.request(
        '/features',
        {
          method: 'PUT',
          body: JSON.stringify({
            revision: manifest.revision,
            features: displayFeatures.map(({ key, enabled, supported }) => ({
              key,
              effective: enabled && supported,
            })),
            ...(this.logLevel && {
              logLevel: this.logLevel.current('display-sidecar'),
            }),
          }),
        },
        options,
      );
      this.report(displayFeatures, manifest.revision, 'applied');
    } catch (error) {
      this.report(displayFeatures, manifest.revision, 'failed');
      throw error;
    }
  }

  private report(
    features: readonly { key: FeatureFlagKey }[],
    revision: number,
    status: 'applied' | 'failed',
  ) {
    this.reporting = true;
    try {
      this.features.markSynchronization(
        features.map(({ key }) => key),
        revision,
        status,
      );
    } finally {
      this.reporting = false;
    }
  }

  async probeHealth(options?: DockerOperationOptions) {
    try {
      const url = displaySidecarUrl(this.config, '/rebroid/display/health');
      const response = await fetch(url, {
        signal: this.requestSignal(2_000, options),
      });
      void response.body?.cancel().catch(() => undefined);
      return response.ok
        ? null
        : `Display sidecar API returned ${response.status}.`;
    } catch (error) {
      return describeHealthProbeFailure(error);
    }
  }

  private async request<T>(
    path: string,
    init: RequestInit = {},
    options?: DockerOperationOptions,
  ): Promise<T> {
    const url = displaySidecarUrl(this.config, `/rebroid/display${path}`);
    const headers = displaySidecarJsonHeaders(this.config, init);
    if (!headers.has('accept')) headers.set('accept', 'application/json');
    const response = await fetch(url, {
      ...init,
      headers,
      signal: this.requestSignal(10_000, options),
    }).catch((error) => {
      throw new RequestRejectedError(
        'conflict',
        `Display sidecar API is not reachable: ${this.engine.errorMessage(error)}`,
        undefined,
        { cause: error },
      );
    });

    if (!response.ok) {
      void response.body?.cancel().catch(() => undefined);
      throw new RequestRejectedError(
        'conflict',
        `Display sidecar API returned ${response.status}.`,
      );
    }

    return readBoundedJsonResponse(response, {
      maxBytes: DISPLAY_SIDECAR_MAX_RESPONSE_BYTES,
    }).catch((error: unknown) => {
      throw new RequestRejectedError(
        'conflict',
        this.describeBodyFailure(error),
      );
    }) as Promise<T>;
  }

  private describeBodyFailure(error: unknown) {
    if (error instanceof ResponseBodyLimitError)
      return 'Display sidecar API response is too large.';
    if (error instanceof InvalidResponseBodyError)
      return 'Display sidecar API returned invalid JSON.';
    return `Display sidecar API response was interrupted: ${this.engine.errorMessage(error)}`;
  }

  private requestSignal(timeoutMs: number, options?: DockerOperationOptions) {
    options?.signal?.throwIfAborted();
    options?.deadline?.throwIfExpired();
    const timeout = AbortSignal.timeout(
      Math.min(timeoutMs, options?.deadline?.remainingMs() ?? timeoutMs),
    );
    return options?.signal
      ? AbortSignal.any([timeout, options.signal])
      : timeout;
  }

  private toAdminDisplaySession(session: DisplaySidecarSession) {
    return {
      id: session.id,
      applicationId: session.appId ?? null,
      ownerUserId: session.ownerUserId ?? null,
      status: session.status,
      createdAt: session.createdAt,
      lastActivityAt: session.lastActivityAt,
      expiresAt: session.expiresAt,
      capabilities: session.capabilities,
    };
  }

  private isDisplaySession(value: unknown): value is DisplaySidecarSession {
    if (!value || typeof value !== 'object') return false;
    const session = value as Partial<DisplaySidecarSession>;
    return (
      typeof session.id === 'string' &&
      (session.appId === undefined || typeof session.appId === 'string') &&
      (session.ownerUserId === undefined ||
        typeof session.ownerUserId === 'string') &&
      (session.status === 'created' ||
        session.status === 'active' ||
        session.status === 'released' ||
        session.status === 'expired') &&
      typeof session.createdAt === 'string' &&
      typeof session.lastActivityAt === 'string' &&
      typeof session.expiresAt === 'string' &&
      Array.isArray(session.capabilities) &&
      session.capabilities.every((item) => typeof item === 'string')
    );
  }
}
