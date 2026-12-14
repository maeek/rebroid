import { timingSafeEqual } from "node:crypto";
import { createServer, IncomingMessage, ServerResponse } from "node:http";
import { firewallAgentSecretHeader } from "@rebroid/core/access/headers";
import {
  InvalidFirewallPolicyError,
  isFirewallApplicationId,
  validatePolicies,
  validatePolicy,
} from "@rebroid/core/firewall/policy";
import {
  firewallRecoveryPendingMessage,
  FirewallPolicyRecoveryPendingError,
  type FirewallPolicyRecovery,
} from "./policy-commands";
import { parsePolicyRemovalQuery } from "./policy-removal-query";
import { log } from "./log";

const maximumBodyBytes = 128 * 1024;

class RequestBodyTooLargeError extends Error {}
class InvalidRequestBodyError extends Error {}

function decodeApplicationId(value: string) {
  try {
    const id = decodeURIComponent(value);
    if (isFirewallApplicationId(id)) return id;
  } catch (error) {
    if (!(error instanceof URIError)) throw error;
  }
  throw new InvalidFirewallPolicyError("Invalid application id.");
}

const json = (response: ServerResponse, status: number, body: unknown) => {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
};

const authorized = (request: IncomingMessage, getSecret: () => string) => {
  const provided = request.headers[firewallAgentSecretHeader];
  if (typeof provided !== "string") return false;
  const secret = getSecret();
  if (!secret) return false;
  const expectedBuffer = Buffer.from(secret);
  const actualBuffer = Buffer.from(provided);
  return (
    expectedBuffer.length === actualBuffer.length &&
    timingSafeEqual(expectedBuffer, actualBuffer)
  );
};

async function readJsonBody(
  request: IncomingMessage,
): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    bytes += chunk.byteLength;
    if (bytes > maximumBodyBytes) {
      request.resume();
      throw new RequestBodyTooLargeError("Request body is too large.");
    }
    chunks.push(chunk);
  }
  if (!bytes) return {};
  let body: unknown;
  try {
    body = JSON.parse(Buffer.concat(chunks, bytes).toString("utf8"));
  } catch {
    throw new InvalidRequestBodyError("Invalid JSON body.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body))
    throw new InvalidRequestBodyError("Invalid JSON body.");
  return body as Record<string, unknown>;
}

interface FirewallAgentServerOptions {
  getSecret: () => string;
  /** The current startup recovery, which can change while restoration is retried. */
  recovery: FirewallPolicyRecovery | (() => FirewallPolicyRecovery);
}

const startupErrorOf = (recovery: FirewallPolicyRecovery) => {
  if (recovery.commands) return "";
  return recovery.error instanceof Error
    ? `Firewall backend is unavailable: ${recovery.error.message}`
    : "Firewall backend is unavailable.";
};

interface Reply {
  status: number;
  body: unknown;
}

const reply = (status: number, body: unknown): Reply => ({ status, body });

type FirewallCommands = NonNullable<FirewallPolicyRecovery["commands"]>;

interface PolicyPath {
  encodedId: string;
  refresh: boolean;
  query: string | undefined;
}

interface RouteContext {
  request: IncomingMessage;
  commands: FirewallCommands;
  path: PolicyPath;
}

interface Route {
  method: string;
  /** Returns the policy path when the URL belongs to this route. */
  match: (url: string) => PolicyPath | null;
  handle: (context: RouteContext) => Promise<Reply> | Reply;
}

const policyPathPattern = /^\/v1\/policies\/([^/?]+)(\/refresh)?(?:\?(.*))?$/;

const parsePolicyPath = (url: string): PolicyPath | null => {
  const match = url.match(policyPathPattern);
  if (!match) return null;
  const [, encodedId, refresh, query] = match;
  return { encodedId, refresh: Boolean(refresh), query };
};

const reconcilePath: PolicyPath = {
  encodedId: "",
  refresh: false,
  query: undefined,
};

function healthReply(current: FirewallPolicyRecovery, getSecret: () => string) {
  const error = [
    getSecret()
      ? ""
      : "Firewall agent shared secret is not configured; policy operations are disabled.",
    startupErrorOf(current),
    current.commands?.recoveryPending ? firewallRecoveryPendingMessage : "",
  ]
    .filter(Boolean)
    .join(" ");
  return reply(error ? 503 : 200, {
    ok: !error,
    status: error ? "unhealthy" : "healthy",
    adapter: current.adapterName ?? null,
    message: error || "Firewall agent is ready.",
    egressRouting: current.commands?.egressRouting ?? {
      supported: false,
      reason: startupErrorOf(current),
    },
  });
}

async function reconcilePolicies({ request, commands }: RouteContext) {
  const input = await readJsonBody(request);
  const desired = validatePolicies(input);
  const { startedAt } = input;
  if (
    typeof startedAt !== "number" ||
    !Number.isSafeInteger(startedAt) ||
    startedAt < 0
  ) {
    throw new InvalidRequestBodyError("Invalid reconciliation timestamp.");
  }
  if (commands.reconcile(desired, startedAt) === "stale") {
    return reply(409, { message: "Stale reconciliation timestamp." });
  }
  return reply(200, {
    status: "applied",
    message: "Firewall policies reconciled.",
  });
}

function removePolicy({ commands, path }: RouteContext) {
  const applicationId = decodeApplicationId(path.encodedId);
  const removal = parsePolicyRemovalQuery(path.query);
  if (!removal) {
    return reply(400, { message: "Invalid policy removal query." });
  }
  const { expectedContainerId, generation, revision } = removal;
  const result = commands.remove(
    applicationId,
    expectedContainerId,
    generation,
    revision,
  );
  if (result === "unchanged") return reply(200, { status: "unchanged" });
  return reply(200, { status: "applied", message: "Firewall policy removed." });
}

async function putPolicy({ request, commands, path }: RouteContext) {
  const policy = validatePolicy(
    decodeApplicationId(path.encodedId),
    await readJsonBody(request),
  );
  const result = path.refresh
    ? commands.refresh(policy)
    : commands.apply(policy);
  if (result === "stale") {
    return reply(409, {
      message: "Stale policy revision, generation, or runtime.",
    });
  }
  return reply(200, { status: "applied", message: "Firewall policy applied." });
}

const routes: readonly Route[] = [
  {
    method: "PUT",
    match: (url) => (url === "/v1/reconcile" ? reconcilePath : null),
    handle: reconcilePolicies,
  },
  {
    method: "DELETE",
    match: (url) => {
      const path = parsePolicyPath(url);
      return path && !path.refresh ? path : null;
    },
    handle: removePolicy,
  },
  { method: "PUT", match: parsePolicyPath, handle: putPolicy },
];

/** Policy URLs without a route for the method are 405; anything else is 404. */
const unroutedReply = (url: string) =>
  parsePolicyPath(url)
    ? reply(405, { message: "Method not allowed." })
    : reply(404, { message: "Not found." });

async function routeCommand(
  request: IncomingMessage,
  commands: FirewallCommands,
) {
  const url = request.url ?? "";
  for (const route of routes) {
    if (route.method !== request.method) continue;
    const path = route.match(url);
    if (path) return route.handle({ request, commands, path });
  }
  return unroutedReply(url);
}

function errorReply(error: unknown) {
  if (error instanceof FirewallPolicyRecoveryPendingError) {
    log.error(error.message, { err: error });
    return reply(503, { message: error.message });
  }
  if (error instanceof RequestBodyTooLargeError) {
    return reply(413, { message: error.message });
  }
  if (
    error instanceof InvalidRequestBodyError ||
    error instanceof InvalidFirewallPolicyError
  ) {
    return reply(400, { message: error.message });
  }
  log.error("Firewall operation failed.", { err: error });
  return reply(500, { message: "Firewall operation failed." });
}

async function handleRequest(
  request: IncomingMessage,
  getSecret: () => string,
  current: FirewallPolicyRecovery,
): Promise<Reply> {
  if (request.url === "/v1/health" && request.method === "GET") {
    return healthReply(current, getSecret);
  }
  if (!authorized(request, getSecret)) {
    return reply(401, { message: "Unauthorized." });
  }
  if (!current.commands) {
    return reply(503, { message: startupErrorOf(current) });
  }
  try {
    return await routeCommand(request, current.commands);
  } catch (error) {
    return errorReply(error);
  }
}

export const createFirewallAgentServer = ({
  getSecret,
  recovery,
}: FirewallAgentServerOptions) => {
  const currentRecovery =
    typeof recovery === "function" ? recovery : () => recovery;
  const server = createServer((request, response) => {
    handleRequest(request, getSecret, currentRecovery())
      .then(({ status, body }) => json(response, status, body))
      .catch((error: unknown) => {
        log.error("Could not answer a request.", { err: error });
        if (!response.headersSent) {
          json(response, 500, { message: "Firewall operation failed." });
        } else {
          response.destroy();
        }
      });
  });
  server.requestTimeout = 15_000;
  server.headersTimeout = 10_000;
  server.keepAliveTimeout = 5_000;
  return server;
};
