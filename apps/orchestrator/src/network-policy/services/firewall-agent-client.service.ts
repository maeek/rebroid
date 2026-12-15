import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import {
  FIREWALL_SERVICE_SETTINGS,
  type FirewallServiceSettingsReader,
} from '../../settings/contracts/settings-ports';
import { firewallAgentSecretHeader } from '@rebroid/core/access/headers';
import type { FirewallAgentPolicy } from '@rebroid/core/firewall/policy';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { z } from 'zod';
import {
  InvalidResponseBodyError,
  parseJsonBody,
  readBoundedStreamText,
} from '../../common/bounded-json-response';
import { ResponseBodyLimitError } from '../../common/bounded-response-body';

const FIREWALL_AGENT_TIMEOUT_MS = 5_000;
/** The agent answers with a few short fields. */
const FIREWALL_AGENT_MAX_RESPONSE_BYTES = 64 * 1024;

const firewallAgentResponseSchema = z
  .looseObject({
    ok: z.boolean().optional(),
    status: z.string().optional(),
    adapter: z.string().nullable().optional(),
    message: z.string().optional(),
    /** Whether the agent can route devices through egress gateways; a missing value means it cannot. */
    egressRouting: z
      .object({
        supported: z.boolean(),
        reason: z.string().nullable().optional(),
      })
      .optional()
      .catch(undefined),
  })
  .optional();

export type FirewallAgentResponse = NonNullable<
  z.infer<typeof firewallAgentResponseSchema>
>;

/**
 * The agent refused the request (HTTP 409) because it already holds a newer
 * policy revision, generation or runtime for the application, or a newer
 * reconciliation snapshot.
 */
export class FirewallAgentStaleError extends Error {
  readonly code = 'firewall_agent_stale';

  constructor() {
    super('Firewall agent rejected a stale policy update.');
    this.name = 'FirewallAgentStaleError';
  }
}

@Injectable()
export class FirewallAgentClientService {
  constructor(
    private readonly config: ConfigService,
    @Inject(FIREWALL_SERVICE_SETTINGS)
    private readonly settings: FirewallServiceSettingsReader,
    private readonly features: FeatureFlagsService,
  ) {}

  health() {
    return this.send('GET', '/v1/health', undefined, false);
  }

  apply(applicationId: string, policy: FirewallAgentPolicy) {
    return this.send(
      'PUT',
      `/v1/policies/${encodeURIComponent(applicationId)}`,
      policy,
    );
  }

  refresh(applicationId: string, policy: FirewallAgentPolicy) {
    return this.send(
      'PUT',
      `/v1/policies/${encodeURIComponent(applicationId)}/refresh`,
      policy,
    );
  }

  remove(
    applicationId: string,
    expectedContainerId?: string,
    generation?: number,
    revision?: number,
  ) {
    const parameters = new URLSearchParams();
    if (expectedContainerId) parameters.set('containerId', expectedContainerId);
    if (generation !== undefined)
      parameters.set('generation', String(generation));
    if (revision !== undefined) parameters.set('revision', String(revision));
    const query = parameters.size ? `?${parameters}` : '';
    return this.send(
      'DELETE',
      `/v1/policies/${encodeURIComponent(applicationId)}${query}`,
    );
  }

  reconcile(
    policies: Array<FirewallAgentPolicy & { applicationId: string }>,
    startedAt: number,
  ) {
    return this.send('PUT', '/v1/reconcile', { policies, startedAt });
  }

  private send(
    method: string,
    path: string,
    body?: unknown,
    authenticated = true,
  ): Promise<FirewallAgentResponse> {
    if (!this.features.isEnabled('feature.firewall')) {
      if (!authenticated) {
        return Promise.resolve({
          ok: true,
          status: 'disabled',
          message: this.features.isInstalled('feature.firewall')
            ? 'Firewall agent integration is disabled.'
            : 'Firewall agent is not installed.',
        });
      }
      this.features.assertEnabled('feature.firewall');
    }
    return this.settings.readFirewallServiceSettings().then((service) => {
      const endpoint = service.endpoint?.trim();
      if (!endpoint) {
        throw new Error('Firewall agent endpoint is not configured.');
      }

      return this.sendWithEndpoint(
        endpoint,
        service.timeoutMs || FIREWALL_AGENT_TIMEOUT_MS,
        method,
        path,
        body,
        authenticated,
      );
    });
  }

  private sendWithEndpoint(
    endpoint: string,
    timeoutMs: number,
    method: string,
    path: string,
    body?: unknown,
    authenticated = true,
  ): Promise<FirewallAgentResponse> {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const sharedSecret = this.config.getOrThrow<string>(
      'app.firewallAgent.sharedSecret',
    );
    const requestImpl = endpoint.startsWith('https://')
      ? httpsRequest
      : httpRequest;
    const requestOptions = this.requestOptions(endpoint, path, method);

    return new Promise((resolve, reject) => {
      const operation = requestImpl(
        {
          ...requestOptions,
          headers: {
            accept: 'application/json',
            ...(authenticated
              ? { [firewallAgentSecretHeader]: sharedSecret }
              : {}),
            ...(payload
              ? {
                  'content-type': 'application/json',
                  'content-length': Buffer.byteLength(payload),
                }
              : {}),
          },
        },
        (response) => {
          readBoundedStreamText(response, FIREWALL_AGENT_MAX_RESPONSE_BYTES)
            .then((text) => {
              const status = response.statusCode ?? 500;
              if (status === 409) {
                reject(new FirewallAgentStaleError());
                return;
              }
              const parsed = parseJsonBody(text, firewallAgentResponseSchema);
              if (status >= 400) {
                reject(
                  new Error(
                    parsed?.message?.slice(0, 500) ||
                      'Firewall agent request failed.',
                  ),
                );
                return;
              }
              resolve(parsed ?? {});
            })
            .catch((error: unknown) => {
              if (error instanceof ResponseBodyLimitError) {
                reject(new Error('Firewall agent response is too large.'));
              } else if (error instanceof InvalidResponseBodyError) {
                reject(
                  new Error(
                    error.reason === 'invalid_json'
                      ? 'Firewall agent returned invalid JSON.'
                      : 'Firewall agent returned an unexpected response.',
                  ),
                );
              } else {
                reject(new Error('Firewall agent response was interrupted.'));
              }
            });
        },
      );
      operation.on('error', (error) => {
        reject(new Error(error.message || 'Firewall agent is unavailable.'));
      });
      operation.setTimeout(timeoutMs, () => {
        operation.destroy(
          new Error(`Firewall agent request timed out after ${timeoutMs}ms.`),
        );
      });
      if (payload) {
        operation.write(payload);
      }
      operation.end();
    });
  }

  private requestOptions(endpoint: string, path: string, method: string) {
    if (endpoint.startsWith('http://') || endpoint.startsWith('https://')) {
      const url = new URL(path, endpoint);
      return {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port,
        path: `${url.pathname}${url.search}`,
        method,
      };
    }

    return {
      socketPath: endpoint,
      path,
      method,
    };
  }
}
