import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  RUNTIME_LOG_LEVEL,
  type RuntimeLogLevelPort,
} from '../../../logging/contracts/runtime-log-level.port';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import {
  EXTERNAL_DEVICE_SETTINGS,
  type ExternalDeviceSettings,
} from '../../../settings/contracts/settings-ports';
import { FeatureFlagsService } from '../../../feature-flags/feature-flags.service';
import {
  externalAdbTcpCheckStatuses,
  externalWirelessPairingStatuses,
  type ExternalWirelessPairing,
  isExternalAdbTcpEndpoint,
  externalDeviceFailures,
  externalDeviceStates,
  externalDesktopModes,
  externalExtraDisplays,
  externalApkUpload,
  externalOperationLimitMs,
  type ExternalAutomationOperation,
} from '@rebroid/core/android/android-device';
import { sidecarSecretHeader } from '@rebroid/core/access/headers';
import { displaySessionStatuses } from '@rebroid/core/android/display-session-status';
import type { DisplaySidecarApiSchemas as BrokerContract } from '@rebroid/display-sidecar-contracts';
import { openAsBlob } from 'node:fs';
import { z } from 'zod';
import { readBoundedJsonResponse } from '../../../common/bounded-json-response';
import { getErrorMessage } from '../../../common/error-message';
import { TargetOperationError } from '../../../workflow-targets/contracts/machine-ports';

/** Broker replies are small records and lists. */
const BROKER_MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
/** Screenshots (16 MiB of base64) and UI dumps carry larger bodies. */
const BROKER_LARGE_MAX_RESPONSE_BYTES = 24 * 1024 * 1024;

/** Connecting to the broker and sending its answer take time besides the operation. */
const BROKER_ANSWER_MARGIN_MS = 500;

interface BrokerRequestOptions {
  method?: string;
  /** Sent as JSON, except for a file. */
  body?: unknown;
  prefix?: string;
  signal?: AbortSignal;
  maxBytes?: number;
  timeoutMs?: number;
  /** The request works on the device: says what the broker tells about a failure. */
  operation?: 'read' | 'change';
}

/** Repeating these after a lost answer is harmless. */
export const readOperations = new Set<ExternalAutomationOperation['operation']>(
  [
    'dumpUi',
    'readClipboard',
    'readLog',
    'listPackages',
    'pullFile',
    'fileExists',
    'listFiles',
  ],
);

const brokerFailure = z.object({
  code: z.string().optional(),
  message: z.string(),
});
/** The broker cannot tell whether the device did what it was asked. */
const lostAnswerCodes = new Set<string | undefined>([
  'adb_timed_out',
  'adb_interrupted',
]);

/** The container of the broker is from an earlier release and lacks an operation. */
export const brokerOutdated = () => {
  const message =
    'The device broker is older than this console. Update the display sidecar image to the same version.';
  return new ConflictException(
    { code: 'external_adb_broker_outdated', message },
    { cause: new TargetOperationError(message, 'failed') },
  );
};

/** What the broker said about an operation, or nothing when it did not say. */
const operationFailure = (
  status: number,
  failure: z.infer<typeof brokerFailure> | undefined,
  operation: 'read' | 'change',
) => {
  // An earlier broker has no such route, or takes the operation for a mistake.
  if (status === 404 && failure?.message.startsWith('Cannot '))
    return brokerOutdated();
  const code = failure?.code;
  if (status === 400 && code !== 'external_operation_invalid')
    return brokerOutdated();
  const message =
    status === 400
      ? 'The device broker refused the values of this operation.'
      : failure?.message;
  // Other messages are about the broker itself, which the user cannot use.
  if (!message || (status !== 400 && !message.startsWith('adb command ')))
    return undefined;
  const lost = operation === 'change' && lostAnswerCodes.has(code);
  return new ConflictException(message, {
    cause: new TargetOperationError(message, lost ? 'uncertain' : 'failed', {
      timedOut: code === 'adb_timed_out',
    }),
  });
};

const connection = z.object({
  state: z.enum(externalDeviceStates),
  failure: z.enum(externalDeviceFailures).nullable(),
  attemptId: z.uuid().nullable(),
  attachmentId: z.uuid().nullable(),
  observedAt: z.iso.datetime().nullable(),
  displaySize: z
    .object({
      width: z.number().int().min(1).max(65535),
      height: z.number().int().min(1).max(65535),
    })
    .optional(),
  desktopMode: z.enum(externalDesktopModes).optional(),
  virtualDisplays: z.boolean().optional(),
  profile: z
    .object({
      manufacturer: z.string().max(64),
      model: z.string().max(64),
      androidRelease: z.string().max(64),
      sdk: z.string().max(64),
      oneUi: z.string().max(64).optional(),
      extraDisplay: z.enum(externalExtraDisplays).optional(),
    })
    .optional(),
}) satisfies z.ZodType<BrokerContract['ExternalAdbConnectionDto']>;
const candidates = z
  .array(
    z.object({
      candidateId: z.uuid(),
      label: z.string().max(120),
      state: z.string().max(48),
    }),
  )
  .max(64) satisfies z.ZodType<BrokerContract['ExternalAdbCandidateDto'][]>;
const instructions = z.object({
  androidPromptObserved: z.boolean(),
  challenge: z
    .string()
    .regex(/^[a-f0-9]{32}$/)
    .nullable(),
  fingerprint: z
    .string()
    .regex(/^(?:[A-F0-9]{2}:){15}[A-F0-9]{2}$/)
    .nullable(),
}) satisfies z.ZodType<BrokerContract['ExternalAdbInstructionsDto']>;
const viewer = z.object({
  session: z.object({
    id: z.uuid(),
    viewerPath: z.string().startsWith('/external-display/viewer/display?'),
    capabilities: z.array(z.string()),
  }),
});
const adminSession = z.object({
  id: z.uuid(),
  appId: z.uuid().optional(),
  ownerUserId: z.string().optional(),
  runtimeId: z.uuid().optional(),
  status: z.enum(displaySessionStatuses),
  createdAt: z.iso.datetime(),
  lastActivityAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  capabilities: z.array(z.string()),
}) satisfies z.ZodType<BrokerContract['DisplaySessionInventoryItemDto']>;

export type ExternalDesktopDisplay = {
  name: string;
  newDisplay: {
    width: number;
    height: number;
    dpi: number;
    desktopMode?: boolean;
  };
};

@Injectable()
export class ExternalAdbBrokerClient {
  private readonly logger = new Logger(ExternalAdbBrokerClient.name);
  private featureSyncFailing = false;

  constructor(
    private readonly config: ConfigService,
    private readonly features: FeatureFlagsService,
    @Inject(EXTERNAL_DEVICE_SETTINGS)
    private readonly settings: ExternalDeviceSettings,
    // The broker is polled every 10 seconds, so a level change reaches it with the next sync.
    @Optional()
    @Inject(RUNTIME_LOG_LEVEL)
    private readonly logLevel?: RuntimeLogLevelPort,
  ) {}

  get enabled() {
    return Boolean(
      this.config.get<string>('app.externalAdb.brokerUrl') &&
      this.config.get<string>('app.externalAdb.brokerSecret'),
    );
  }

  checkReadiness(signal: AbortSignal) {
    return this.request(
      '/health/ready',
      z.object({
        ok: z.literal(true),
        externalAdb: z.object({
          adb: z.literal(true),
          keyStorage: z.literal(true),
          usb: z.enum(['configured', 'not_configured', 'unavailable']),
        }),
      }),
      { prefix: '', signal },
    );
  }

  async listCandidates() {
    return this.request('/candidates', candidates);
  }

  async resolveCandidate(candidateId: string) {
    return this.request(
      `/candidates/${encodeURIComponent(candidateId)}`,
      z.object({
        selector: z.string().regex(/^[a-f0-9]{64}$/),
      }),
    );
  }

  pairWireless(input: ExternalWirelessPairing) {
    const endpoint = z.string().refine(isExternalAdbTcpEndpoint).optional();
    return this.request(
      '/wireless-pair',
      z.object({
        status: z.enum(externalWirelessPairingStatuses),
        pairingEndpoint: endpoint,
        connectionEndpoint: endpoint,
      }) satisfies z.ZodType<BrokerContract['WirelessPairingResultDto']>,
      { method: 'POST', body: input },
    );
  }

  checkTcpEndpoint(endpoint: string, signal: AbortSignal) {
    return this.request(
      '/tcp-check',
      z.object({
        status: z.enum(externalAdbTcpCheckStatuses),
      }) satisfies z.ZodType<BrokerContract['ExternalAdbTcpCheckDto']>,
      { method: 'POST', body: { endpoint }, signal },
    );
  }

  connect(
    id: string,
    attemptId: string,
    input: { transport: 'usb' | 'tcp'; selector: string },
  ) {
    return this.request(this.attemptPath(id, attemptId), connection, {
      method: 'POST',
      body: input,
    });
  }

  inspect(id: string, attemptId: string, signal?: AbortSignal) {
    return this.request(this.attemptPath(id, attemptId), connection, {
      signal,
    });
  }

  instructions(id: string, attemptId: string) {
    return this.request(
      `${this.attemptPath(id, attemptId)}/instructions`,
      instructions,
    );
  }

  verify(id: string, attemptId: string, proof: string, code?: string) {
    return this.request(
      `${this.attemptPath(id, attemptId)}/verify`,
      connection,
      { method: 'POST', body: { proof, code } },
    );
  }

  verifyTrusted(id: string, attemptId: string, trustDigest: string) {
    return this.request(
      `${this.attemptPath(id, attemptId)}/verify`,
      connection,
      { method: 'POST', body: { proof: 'trusted', trustDigest } },
    );
  }

  trust(id: string, attemptId: string) {
    return this.request(
      `${this.attemptPath(id, attemptId)}/trust`,
      z.object({ digest: z.string().regex(/^[a-f0-9]{64}$/) }),
      { method: 'POST' },
    );
  }

  untrust(id: string, attemptId: string) {
    return this.request(
      `${this.attemptPath(id, attemptId)}/trust`,
      z.object({ removed: z.boolean() }),
      { method: 'DELETE' },
    );
  }

  detach(id: string, attemptId: string) {
    return this.request(
      this.attemptPath(id, attemptId),
      z.object({ detached: z.literal(true) }),
      { method: 'DELETE' },
    );
  }

  createViewer(
    id: string,
    ownerUserId: string,
    attachmentId: string,
    capabilities: string[],
    desktop?: ExternalDesktopDisplay,
  ) {
    return this.request('/sessions', viewer, {
      method: 'POST',
      body: {
        appId: id,
        ownerUserId,
        udid: attachmentId,
        runtimeId: attachmentId,
        capabilities,
        ...(desktop && {
          surfaceId: 'desktop',
          displayName: desktop.name,
          newDisplay: desktop.newDisplay,
        }),
      },
      prefix: '/rebroid/display',
    });
  }

  screenshot(id: string, attachmentId: string, signal?: AbortSignal) {
    return this.request(
      `/devices/${id}/attachments/${attachmentId}/screenshot`,
      z.object({
        pngBase64: z
          .string()
          .min(12)
          .max(16 * 1024 * 1024),
      }),
      { signal, maxBytes: BROKER_LARGE_MAX_RESPONSE_BYTES },
    );
  }

  automate<T>(
    id: string,
    attachmentId: string,
    input: ExternalAutomationOperation,
    schema: z.ZodType<T>,
    signal?: AbortSignal,
  ) {
    return this.request(
      `/devices/${id}/attachments/${attachmentId}/automation`,
      schema,
      {
        method: 'POST',
        body: input,
        signal,
        maxBytes: BROKER_LARGE_MAX_RESPONSE_BYTES,
        timeoutMs: externalOperationLimitMs(input) + BROKER_ANSWER_MARGIN_MS,
        operation: readOperations.has(input.operation) ? 'read' : 'change',
      },
    );
  }

  /** Sends an APK to the broker, which installs it on the device. */
  async installApk(
    id: string,
    attachmentId: string,
    filePath: string,
    timeoutMs: number,
    signal?: AbortSignal,
  ) {
    return this.request(
      `/devices/${id}/attachments/${attachmentId}/automation/apk?timeoutMs=${timeoutMs}`,
      z.object({
        installed: z.boolean(),
        reason: z.string().nullable(),
      }) satisfies z.ZodType<BrokerContract['ExternalApkInstallDto']>,
      {
        method: 'POST',
        body: await openAsBlob(filePath, {
          type: externalApkUpload.contentType,
        }),
        signal,
        timeoutMs:
          externalOperationLimitMs({ timeoutMs }) + BROKER_ANSWER_MARGIN_MS,
        operation: 'change',
      },
    );
  }

  logcat(id: string, attachmentId: string) {
    return this.request(
      `/devices/${id}/attachments/${attachmentId}/logcat`,
      z.object({
        collectedAt: z.iso.datetime(),
        output: z.string().max(256 * 1024),
      }),
    );
  }

  desktopMode(id: string, attachmentId: string) {
    const property = z.string().max(64);
    const mode = z.enum(externalDesktopModes).nullable();
    return this.request(
      `/devices/${id}/attachments/${attachmentId}/desktop-mode`,
      z.object({
        checkedAt: z.iso.datetime(),
        manufacturer: property,
        model: property,
        androidRelease: property,
        sdk: property,
        oneUi: property,
        dexPackages: z.array(z.string().max(128)).max(8),
        virtualDisplays: z.boolean(),
        desktopMode: mode,
        attachmentDesktopMode: mode,
        attachmentVirtualDisplays: z.boolean(),
        reason: z.string().max(200).nullable(),
      }) satisfies z.ZodType<BrokerContract['ExternalDesktopModeDto']>,
    );
  }

  @Cron('*/10 * * * * *', {
    name: 'external-display-features',
    waitForCompletion: true,
  })
  async refreshFeatureSnapshot() {
    if (!this.enabled) return;
    try {
      await this.synchronizeViewerFeatures();
      if (this.featureSyncFailing)
        this.logger.log('External display features synchronized again.');
      this.featureSyncFailing = false;
    } catch (error) {
      // Warn once per outage; the broker is polled every 10 seconds.
      if (!this.featureSyncFailing)
        this.logger.warn(
          `Could not synchronize external display features: ${getErrorMessage(error)}`,
        );
      this.featureSyncFailing = true;
    }
  }

  async synchronizeViewerFeatures(signal?: AbortSignal) {
    const tcpPolicy = await this.settings.readExternalAdbTcpPolicy();
    const { revision, features } = this.features.getManifest();
    const webrtc = features.some(
      (feature) =>
        feature.key === 'feature.display-webrtc' &&
        feature.enabled &&
        feature.supported,
    );
    return this.request('/features', z.object({ revision: z.number() }), {
      method: 'PUT',
      body: {
        revision,
        ...(tcpPolicy && { tcpPolicy }),
        ...(this.logLevel && {
          logLevel: this.logLevel.current('external-adb'),
        }),
        features: [
          { key: 'feature.display-virtual', effective: false },
          { key: 'feature.display-webrtc', effective: webrtc },
          {
            key: 'feature.external-devices',
            effective: this.features.isEnabled('feature.external-devices'),
          },
        ],
      },
      prefix: '/rebroid/display',
      signal,
    });
  }

  listViewers() {
    return this.request(
      '/sessions/inventory',
      z.object({ items: z.array(adminSession).max(256) }),
      { prefix: '/rebroid/display' },
    );
  }

  async releaseViewer(id: string) {
    return this.request(`/sessions/${id}`, adminSession, {
      method: 'DELETE',
      prefix: '/rebroid/display',
    });
  }

  revokeViewers(ownerUserIds: string[]) {
    return this.request(
      '/sessions/revoke',
      z.object({ released: z.number().int().nonnegative() }),
      {
        method: 'POST',
        body: { ownerUserIds },
        prefix: '/rebroid/display',
      },
    );
  }

  private attemptPath(id: string, attemptId: string) {
    return `/devices/${encodeURIComponent(id)}/attempts/${encodeURIComponent(attemptId)}`;
  }

  private async request<T>(
    path: string,
    schema: z.ZodType<T>,
    {
      method = 'GET',
      body,
      prefix = '/rebroid/external-adb',
      signal,
      maxBytes = BROKER_MAX_RESPONSE_BYTES,
      timeoutMs = 8_000,
      operation,
    }: BrokerRequestOptions = {},
  ): Promise<T> {
    const base = this.config.get<string>('app.externalAdb.brokerUrl');
    const secret = this.config.get<string>('app.externalAdb.brokerSecret');
    if (!base || !secret) throw this.unavailable();
    signal?.throwIfAborted();
    const timeout = AbortSignal.timeout(timeoutMs);
    const isFile = body instanceof Blob;
    const request = {
      method,
      ...(body !== undefined && {
        body: isFile ? body : JSON.stringify(body),
      }),
    };
    let response: Response;
    let failure: z.infer<typeof brokerFailure> | undefined;
    try {
      response = await fetch(`${base.replace(/\/$/, '')}${prefix}${path}`, {
        ...request,
        headers: {
          [sidecarSecretHeader]: secret,
          ...(body !== undefined && {
            'content-type': isFile ? body.type : 'application/json',
          }),
        },
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        redirect: 'error',
      });
      if (response.ok)
        return await readBoundedJsonResponse(response, { maxBytes, schema });
      if (operation)
        failure = await readBoundedJsonResponse(response, {
          maxBytes,
          schema: brokerFailure,
        }).catch(() => {
          signal?.throwIfAborted();
          return undefined;
        });
      else await response.body?.cancel();
    } catch {
      signal?.throwIfAborted();
      throw this.unavailable();
    }
    if (response.status === 409)
      throw new ConflictException({
        code: 'external_adb_attempt_conflict',
        message:
          'Check the current device connection and verification details.',
      });
    const told =
      operation && operationFailure(response.status, failure, operation);
    if (told) throw told;
    if (response.status === 404)
      throw new NotFoundException('External display session is unavailable.');
    throw this.unavailable();
  }

  private unavailable() {
    return new ServiceUnavailableException({
      code: 'external_adb_broker_unavailable',
      message: 'External ADB is unavailable.',
    });
  }
}
