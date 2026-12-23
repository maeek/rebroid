import { setTimeout as delay } from "node:timers/promises";
import {
  type AgentIdentity,
  type AgentLog,
  backoffMs,
  connectionProblem,
  createAgentKey,
  enrolAgent,
  EnrolmentError,
  readEnrolmentToken,
  sha256,
} from "@rebroid/agent-protocol";
import {
  readIdentity,
  readPendingKey,
  writeIdentity,
  writePendingKey,
} from "./identity-file";

const SPENT_TOKEN_DELAY_MS = 60_000;
/** How long a host with an identity stays away to enrol again. */
const PATIENCE_MS = 120_000;

const isTokenRefused = (error: unknown) =>
  error instanceof EnrolmentError &&
  (error.kind === "invalid-token" || error.kind === "malformed-token");

/** Whether another attempt with the same token would end the same way. */
const isFinal = (error: unknown) =>
  isTokenRefused(error) ||
  (error instanceof EnrolmentError && error.kind === "wrong-authority");

/** Where a token leads. Safe to log, unlike the token. */
const addressIn = (token: string): string | null =>
  readEnrolmentToken(token)?.address ?? null;

/**
 * One key for every attempt with a token, also those of the next process: the
 * orchestrator binds the token to the first, whose reply may be lost.
 */
const keyFor = async (stateDir: string, token: string): Promise<string> => {
  const tokenHash = sha256(token);
  const pending = await readPendingKey(stateDir);
  if (pending?.tokenHash === tokenHash) return pending.privateKey;
  const privateKey = createAgentKey();
  await writePendingKey(stateDir, { tokenHash, privateKey });
  return privateKey;
};

/**
 * The identity this agent uses: the stored one, or a new one when `token` did
 * not make the stored one. A stored identity is used again when the token is
 * refused, so a restart with a spent token does no harm, and when enrolment
 * fails for `PATIENCE_MS`. Without one it tries until `signal` aborts. Null
 * without an identity and a token.
 */
export const obtainIdentity = async (
  { stateDir, token }: { stateDir: string; token: string | undefined },
  log: AgentLog,
  signal: AbortSignal,
): Promise<AgentIdentity | null> => {
  const stored = await readIdentity(stateDir);
  if (!token || stored?.tokenHash === sha256(token)) return stored;
  const key = await keyFor(stateDir, token);
  const startedAt = Date.now();
  for (let failures = 1; ; failures += 1) {
    try {
      const identity = await enrolAgent(token, signal, key);
      await writeIdentity(stateDir, identity);
      log.info("Enrolled this host", { address: identity.address });
      return identity;
    } catch (error) {
      signal.throwIfAborted();
      const isOver = isFinal(error) || Date.now() - startedAt >= PATIENCE_MS;
      const keepsIdentity = stored !== null && isOver;
      log.warn("Could not enrol this host", {
        address: addressIn(token),
        reason: connectionProblem(error),
        keepsIdentity,
      });
      if (keepsIdentity) return stored;
      await delay(
        isTokenRefused(error) ? SPENT_TOKEN_DELAY_MS : backoffMs(failures),
        undefined,
        { signal },
      );
    }
  }
};
