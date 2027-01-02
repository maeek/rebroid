import type { AssistantMark } from '@rebroid/core/access/assistant-mark';
import {
  AUTOMATION_AI_DEFAULT_CAPABILITIES_HEADER,
  isDefaultAiCapability,
} from '@rebroid/core/automation/ai-run';
import { stepRefusedMessage } from '@rebroid/core/automation/run-failures';
import { stepRefusalSchema } from '@rebroid/core/contracts/automations';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import type { AutomationDefinition } from '@rebroid/core/automation/definition';
import {
  parseRuntimeQuotaHeader,
  runtimeQuotaHeaders,
} from '@rebroid/core/machines/runtime-quota';
import {
  allowBroadEgressHeader,
  workspaceCallerHeaders,
  orchestratorSecretHeader,
} from '@rebroid/core/access/headers';
import { readGroupIds } from '../../common/caller-headers';
import { transportCode } from '../../common/transport-code';
import type {
  DeviceTarget,
  NoMachineTarget,
  TargetAuthorizationRequest,
  WorkflowTarget,
} from '../../workflow-targets/contracts/workflow-targets.port';

export class AutomationAuthorizationError extends Error {
  constructor(
    message: string,
    readonly requestId: string,
    readonly code: string,
    readonly httpStatus?: number,
  ) {
    super(message);
  }
}

type AuthorizedTarget =
  string | Exclude<WorkflowTarget, DeviceTarget | NoMachineTarget> | null;

const targetFields = (target: AuthorizedTarget) => {
  if (target === null) return {};
  return typeof target === 'string' ? { targetDeviceId: target } : { target };
};

@Injectable()
export class AutomationRunAuthorizationService {
  private readonly logger = new Logger(AutomationRunAuthorizationService.name);
  constructor(private readonly config: ConfigService) {}

  async assertAllowed(
    ownerUserId: string,
    definition: AutomationDefinition,
    /** A device by its id. Null for a run without a machine. */
    target: AuthorizedTarget,
    request: AutomationAuthorizationRequest,
    abortSignal?: AbortSignal,
  ) {
    const requestId = randomUUID();
    const response = await this.requestAuthorization(
      {
        ownerUserId,
        definition,
        ...targetFields(target),
        ...request,
      },
      requestId,
      abortSignal,
    );
    await this.assertAuthorized(response, requestId);
    const permissions = readPermissions(response, requestId);
    if (request.operation === 'attach')
      return {
        ...permissions,
        maxOpenApps: undefined,
        maxSessionSeconds: undefined,
      };
    const groups = response.headers.get(workspaceCallerHeaders.groups);
    return {
      ...permissions,
      ...this.readQuota(response, request.operation, requestId),
      ...(groups !== null && { groupIds: readGroupIds(groups) }),
    };
  }

  /** Asks the web service to authorize the run. Transport failures carry a stable code. */
  private async requestAuthorization(
    body: Record<string, unknown>,
    requestId: string,
    abortSignal?: AbortSignal,
  ) {
    const base = this.config.getOrThrow<string>('app.webInternalUrl');
    const secret = this.config.getOrThrow<string>('app.sharedSecret');
    const timeout = AbortSignal.timeout(10_000);
    return fetch(new URL('/api/internal/automations/authorize', base), {
      method: 'POST',
      redirect: 'error',
      headers: {
        'content-type': 'application/json',
        [orchestratorSecretHeader]: secret,
        'x-request-id': requestId,
        [AUTOMATION_AI_DEFAULT_CAPABILITIES_HEADER]: '1',
      },
      body: JSON.stringify(body),
      signal: abortSignal ? AbortSignal.any([abortSignal, timeout]) : timeout,
    }).catch((error: unknown) => {
      abortSignal?.throwIfAborted();
      const timedOut = timeout.aborted;
      const code = timedOut
        ? 'authorization_timeout'
        : 'authorization_unreachable';
      this.logger.warn({
        requestId,
        code,
        transportCode: transportCode(error),
      });
      throw new AutomationAuthorizationError(
        timedOut
          ? 'Workflow authorization timed out.'
          : 'The web service could not be reached to authorize this workflow.',
        requestId,
        code,
      );
    });
  }

  private async assertAuthorized(response: Response, requestId: string) {
    if (response.ok) return;
    const { code, message } = authorizationResponseFailure(response.status);
    this.logger.warn({ requestId, code, httpStatus: response.status });
    throw new AutomationAuthorizationError(
      (response.status === 403 && (await refusedStep(response))) || message,
      requestId,
      code,
      response.status,
    );
  }

  /** Reads the owner's limits for starting or connecting a target. */
  private readQuota(
    response: Response,
    operation: 'start' | 'connect',
    requestId: string,
  ) {
    const invalidQuota = (message: string) => {
      const code = 'authorization_invalid_quota';
      this.logger.warn({ requestId, code });
      return new AutomationAuthorizationError(message, requestId, code);
    };
    const maxOpenApps = readLimit(
      response.headers.get(runtimeQuotaHeaders.maxOpenApps),
    );
    if (maxOpenApps === null)
      throw invalidQuota(
        'Workflow authorization did not provide a valid open application limit.',
      );
    if (operation === 'start')
      return { maxOpenApps, maxSessionSeconds: undefined };
    // A connection keeps the owner's session limit, as when they connect it themselves.
    const maxSessionSeconds = readLimit(
      response.headers.get(runtimeQuotaHeaders.maxSessionSeconds) ??
        'unlimited',
    );
    if (maxSessionSeconds === null)
      throw invalidQuota(
        'Workflow authorization did not provide a valid session limit.',
      );
    return { maxOpenApps, maxSessionSeconds };
  }
}

interface AutomationAuthorizationRequest extends TargetAuthorizationRequest {
  webhook?: true;
  apiTokenId?: string;
  /** The AI assistants that wrote or started the run. */
  assistant?: AssistantMark;
}

/** Names the step and the permission when web says which one the owner lacks. */
const refusedStep = async (response: Response) => {
  const refusal = stepRefusalSchema.safeParse(
    await response.json().catch(() => null),
  );
  return refusal.success ? stepRefusedMessage(refusal.data) : undefined;
};

/** Reads broad egress and the default AI capabilities granted to the run. */
const readPermissions = (response: Response, requestId: string) => {
  const canUseInternet =
    response.headers.get(allowBroadEgressHeader) === 'true';
  const capabilityHeader = response.headers.get(
    AUTOMATION_AI_DEFAULT_CAPABILITIES_HEADER,
  );
  const defaultAiCapabilities = capabilityHeader
    ? capabilityHeader.split(',')
    : [];
  if (!defaultAiCapabilities.every(isDefaultAiCapability)) {
    throw new AutomationAuthorizationError(
      'Workflow authorization provided invalid AI capabilities.',
      requestId,
      'authorization_invalid_capabilities',
    );
  }
  return {
    canUseInternet,
    ...(capabilityHeader === null ? {} : { defaultAiCapabilities }),
  };
};

/** Reads `unlimited` or a whole number; `null` means the header is invalid. */
const readLimit = (value: string | null) =>
  value === 'unlimited' ? undefined : parseRuntimeQuotaHeader(value);

const authorizationResponseFailure = (status: number) => {
  if (status === 401)
    return {
      code: 'authorization_credentials',
      message: 'The web service rejected the orchestrator credentials.',
    };
  if (status === 403)
    return {
      code: 'authorization_rejected',
      message: 'Workflow authorization was rejected.',
    };
  if (status === 400)
    return {
      code: 'authorization_invalid_request',
      message: 'The web service rejected the authorization request format.',
    };
  return {
    code: 'authorization_unavailable',
    message: 'The web service could not authorize this workflow.',
  };
};
