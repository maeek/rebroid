import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { z } from "zod";
import { firewallAgentSecretHeader } from "../access/headers";
import type { FirewallAgentPolicy } from "./policy";

/** The service answers with a few short fields. */
const MAX_RESPONSE_BYTES = 64 * 1024;

const answerSchema = z
  .looseObject({
    ok: z.boolean().optional(),
    status: z.string().optional(),
    adapter: z.string().nullable().optional(),
    message: z.string().optional(),
    /** Whether the service can route devices through egress gateways; a missing value means it cannot. */
    egressRouting: z
      .object({
        supported: z.boolean(),
        reason: z.string().nullable().optional(),
      })
      .optional()
      .catch(undefined),
  })
  .optional();

export type FirewallAgentResponse = NonNullable<z.infer<typeof answerSchema>>;

/**
 * The firewall service refused the request (HTTP 409) because it already holds
 * a newer policy revision, generation or runtime for the application, or a
 * newer reconciliation snapshot.
 */
export class FirewallAgentStaleError extends Error {
  readonly code = "firewall_agent_stale";

  constructor() {
    super("Firewall agent rejected a stale policy update.");
    this.name = "FirewallAgentStaleError";
  }
}

export interface FirewallService {
  /** An address, or the path of a Unix socket. */
  endpoint: string;
  timeoutMs: number;
  sharedSecret: string;
}

/** One request to the firewall service. */
export interface FirewallRequest {
  method: string;
  path: string;
  body?: unknown;
  authenticated?: boolean;
}

/** The requests of the firewall service's API. */
export const firewallRequests = {
  health: (): FirewallRequest => ({
    method: "GET",
    path: "/v1/health",
    authenticated: false,
  }),
  apply: (
    applicationId: string,
    policy: FirewallAgentPolicy,
  ): FirewallRequest => ({
    method: "PUT",
    path: `/v1/policies/${encodeURIComponent(applicationId)}`,
    body: policy,
  }),
  refresh: (
    applicationId: string,
    policy: FirewallAgentPolicy,
  ): FirewallRequest => ({
    method: "PUT",
    path: `/v1/policies/${encodeURIComponent(applicationId)}/refresh`,
    body: policy,
  }),
  remove: (
    applicationId: string,
    expectedContainerId?: string,
    generation?: number,
    revision?: number,
  ): FirewallRequest => {
    const parameters = new URLSearchParams();
    if (expectedContainerId) parameters.set("containerId", expectedContainerId);
    if (generation !== undefined)
      parameters.set("generation", String(generation));
    if (revision !== undefined) parameters.set("revision", String(revision));
    const query = parameters.size ? `?${parameters}` : "";
    return {
      method: "DELETE",
      path: `/v1/policies/${encodeURIComponent(applicationId)}${query}`,
    };
  },
  /** The complete inventory: the service removes the rules of everything else. */
  reconcile: (
    policies: (FirewallAgentPolicy & { applicationId: string })[],
    startedAt: number,
  ): FirewallRequest => ({
    method: "PUT",
    path: "/v1/reconcile",
    body: { policies, startedAt },
  }),
};

const addressOf = (endpoint: string, path: string) => {
  if (!/^https?:\/\//.test(endpoint)) return { socketPath: endpoint, path };
  const url = new URL(path, endpoint);
  return {
    protocol: url.protocol,
    hostname: url.hostname,
    port: url.port,
    path: `${url.pathname}${url.search}`,
  };
};

const readText = async (response: AsyncIterable<Buffer>) => {
  const chunks: Buffer[] = [];
  let bytes = 0;
  try {
    for await (const chunk of response) {
      bytes += chunk.byteLength;
      if (bytes > MAX_RESPONSE_BYTES) break;
      chunks.push(chunk);
    }
  } catch (cause) {
    throw new Error("Firewall agent response was interrupted.", { cause });
  }
  if (bytes > MAX_RESPONSE_BYTES)
    throw new Error("Firewall agent response is too large.");
  return Buffer.concat(chunks).toString("utf8");
};

const parseAnswer = (text: string) => {
  let value: unknown;
  try {
    value = text.trim() ? JSON.parse(text) : undefined;
  } catch (cause) {
    throw new Error("Firewall agent returned invalid JSON.", { cause });
  }
  const parsed = answerSchema.safeParse(value);
  if (!parsed.success)
    throw new Error("Firewall agent returned an unexpected response.");
  return parsed.data;
};

/** Asks the firewall service of this host. */
export const askFirewall = (
  { endpoint, timeoutMs, sharedSecret }: FirewallService,
  { method, path, body, authenticated = true }: FirewallRequest,
): Promise<FirewallAgentResponse> => {
  const payload = body === undefined ? undefined : JSON.stringify(body);
  const send = endpoint.startsWith("https://") ? httpsRequest : httpRequest;
  return new Promise((resolve, reject) => {
    const operation = send(
      {
        ...addressOf(endpoint, path),
        method,
        headers: {
          accept: "application/json",
          ...(authenticated && { [firewallAgentSecretHeader]: sharedSecret }),
          ...(payload && {
            "content-type": "application/json",
            "content-length": Buffer.byteLength(payload),
          }),
        },
      },
      (response) => {
        readText(response)
          .then((text) => {
            const status = response.statusCode ?? 500;
            if (status === 409) throw new FirewallAgentStaleError();
            const answer = parseAnswer(text);
            if (status >= 400)
              throw new Error(
                answer?.message?.slice(0, 500) ||
                  "Firewall agent request failed.",
              );
            resolve(answer ?? {});
          })
          .catch(reject);
      },
    );
    operation.on("error", (error) =>
      reject(
        new Error(error.message || "Firewall agent is unavailable.", {
          cause: error,
        }),
      ),
    );
    operation.setTimeout(timeoutMs, () => {
      operation.destroy(
        new Error(`Firewall agent request timed out after ${timeoutMs}ms.`),
      );
    });
    operation.end(payload);
  });
};
