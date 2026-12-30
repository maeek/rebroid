import {
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import {
  orchestratorSecretHeader,
  viewerAuthorizationHeaders,
} from "@rebroid/core/access/headers";
import type { IncomingHttpHeaders } from "node:http";
import { z } from "zod";
import { SidecarConfigService } from "../shared/sidecar-config.service";
import { DisplaySessionService } from "./display-session.service";
import type { DisplaySession } from "./display.types";

const authorizationSchema = z.object({
  ownerUserId: z.string().min(1).max(200),
  accountSessionId: z.string().min(1).max(128).optional(),
  capabilities: z.object({
    control: z.boolean(),
    clipboard: z.boolean(),
    screenshot: z.boolean(),
  }),
});
const sessionIdSchema = z.uuid();
// Keep the authorization path uniform for an unknown or foreign session ID.
const missingTarget = {
  appId: "ffffffff-ffff-4fff-8fff-ffffffffffff",
  runtimeId: "0".repeat(64),
  ownerUserId: "-",
};
const recheckIntervalMs = 10_000;
const authorizationTimeoutMs = 2_000;
/** How long an open viewer lives without an answer: long enough for the web app to restart. */
const unverifiedMs = 60_000;

/** The web app did not answer, which says nothing about the account. */
class AccountUnreachableError extends Error {}

type AccessWatch = {
  listeners: Set<() => void>;
  stop: () => void;
};

const sessionUnavailable = () =>
  new NotFoundException({
    code: "display_session_unavailable",
    message: "Display session not found.",
    statusCode: 404,
  });

@Injectable()
export class DisplayViewerAccessService {
  private readonly logger = new Logger(DisplayViewerAccessService.name);
  private readonly watches = new Map<string, AccessWatch>();

  constructor(
    private readonly config: SidecarConfigService,
    private readonly sessions: DisplaySessionService,
  ) {}

  async admit(id: string, headers: IncomingHttpHeaders, signal?: AbortSignal) {
    signal?.throwIfAborted();
    const credentials = this.browserCredentials(headers);
    if (!sessionIdSchema.safeParse(id).success) throw sessionUnavailable();

    const authorize = async (signal?: AbortSignal) => {
      const session = this.sessions.find(id);
      const target =
        session?.appId && session.ownerUserId && session.runtimeId
          ? {
              appId: session.appId,
              ownerUserId: session.ownerUserId,
              runtimeId: session.runtimeId,
            }
          : missingTarget;
      const account = await this.readAccount(credentials, target, signal);
      if (
        !session ||
        target === missingTarget ||
        this.sessions.get(id) !== session ||
        account.ownerUserId !== session.ownerUserId ||
        !session.capabilities.every((capability) => {
          if (capability === "video" || capability === "audio") return true;
          if (
            capability === "control" ||
            capability === "clipboard" ||
            capability === "screenshot"
          ) {
            return account.capabilities[capability];
          }
          return false;
        })
      ) {
        throw sessionUnavailable();
      }
      if (this.config.externalAdbEnabled)
        this.sessions.assertCapability(session, "video");
      this.sessions.renewLifetime(session);
      return { session, accountSessionId: account.accountSessionId };
    };

    const { session, accountSessionId } = await authorize(signal).catch(
      (error: unknown) => {
        // Nothing opens without an answer.
        throw error instanceof AccountUnreachableError
          ? sessionUnavailable()
          : error;
      },
    );
    signal?.throwIfAborted();
    this.sessions.activate(session);
    const watchKey = createHash("sha256")
      .update(JSON.stringify([id, credentials]))
      .digest("hex");
    return {
      session,
      accountSessionKey: accountSessionId
        ? createHash("sha256")
            .update(JSON.stringify([id, accountSessionId]))
            .digest("hex")
        : watchKey,
      watch: (onRevoked: () => void) =>
        this.watch(watchKey, session, authorize, onRevoked),
    };
  }

  private browserCredentials(headers: IncomingHttpHeaders) {
    const { host, origin } = headers;
    const protocol =
      headers["x-forwarded-proto"] === "https" ? "https" : "http";
    const cookie = headers.cookie
      ?.split(";")
      .map((part) => part.trim())
      .filter((part) =>
        /^(?:__Secure-)?next-auth\.session-token(?:\.\d+)?=/.test(part),
      )
      .join("; ");
    if (!host || !origin || !cookie) throw new UnauthorizedException();
    let expected: string;
    try {
      expected = new URL(`${protocol}://${host}`).origin;
    } catch {
      throw new UnauthorizedException();
    }
    if (origin !== expected) throw new UnauthorizedException();
    return { cookie, host, protocol };
  }

  private async readAccount(
    credentials: ReturnType<DisplayViewerAccessService["browserCredentials"]>,
    target: typeof missingTarget,
    signal?: AbortSignal,
  ) {
    const secret = this.config.sharedSecret;
    if (!secret) throw sessionUnavailable();
    const timeout = AbortSignal.timeout(authorizationTimeoutMs);
    let response: Response;
    let body: unknown;
    // Never include the request or its credentials in public errors or logs.
    try {
      response = await fetch(
        new URL("/api/internal/viewer/authorize", this.config.webInternalUrl),
        {
          headers: {
            cookie: credentials.cookie,
            "x-forwarded-host": credentials.host,
            "x-forwarded-proto": credentials.protocol,
            [orchestratorSecretHeader]: secret,
            [viewerAuthorizationHeaders.app]: target.appId,
            [viewerAuthorizationHeaders.runtime]: target.runtimeId,
            [viewerAuthorizationHeaders.owner]: target.ownerUserId,
            ...(this.config.externalAdbEnabled && {
              [viewerAuthorizationHeaders.kind]: "external",
            }),
          },
          // A signed-out browser is sent to the sign-in page, which is a refusal.
          redirect: "manual",
          signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        },
      );
      if (response.ok) body = await response.json();
      else await response.body?.cancel();
    } catch {
      signal?.throwIfAborted();
      throw new AccountUnreachableError();
    }
    signal?.throwIfAborted();
    if (response.status >= 500) throw new AccountUnreachableError();
    const account = authorizationSchema.safeParse(body);
    if (!account.success) throw sessionUnavailable();
    return account.data;
  }

  private watch(
    key: string,
    session: DisplaySession,
    authorize: (signal: AbortSignal) => Promise<unknown>,
    onRevoked: () => void,
  ) {
    if (this.sessions.get(session.id) !== session) throw sessionUnavailable();
    const watch =
      this.watches.get(key) ?? this.startWatch(key, session, authorize);
    const listener = () => onRevoked();
    watch.listeners.add(listener);
    return () => {
      if (watch.listeners.delete(listener) && !watch.listeners.size)
        watch.stop();
    };
  }

  private startWatch(
    key: string,
    session: DisplaySession,
    authorize: (signal: AbortSignal) => Promise<unknown>,
  ): AccessWatch {
    const controller = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    let unverified: NodeJS.Timeout | undefined;
    const stop = () => {
      clearTimeout(timer);
      clearTimeout(unverified);
      unsubscribe();
      controller.abort();
      if (this.watches.get(key) === watch) this.watches.delete(key);
    };
    const watch: AccessWatch = { listeners: new Set(), stop };
    const revoke = () => {
      if (controller.signal.aborted) return;
      stop();
      const listeners = [...watch.listeners];
      watch.listeners.clear();
      for (const listener of listeners) {
        try {
          listener();
        } catch {
          this.logger.warn("Display consumer failed to handle revoked access.");
        }
      }
    };
    const unsubscribe = this.sessions.onClosed((id) => {
      if (id === session.id) revoke();
    });
    const confirmed = () => {
      if (controller.signal.aborted) return;
      clearTimeout(unverified);
      unverified = setTimeout(revoke, unverifiedMs);
      unverified.unref();
    };
    const recheck = async () => {
      try {
        await authorize(controller.signal);
        confirmed();
      } catch (error) {
        if (!(error instanceof AccountUnreachableError)) return revoke();
      }
      schedule();
    };
    const schedule = () => {
      if (controller.signal.aborted) return;
      timer = setTimeout(() => {
        recheck().catch(revoke);
      }, recheckIntervalMs);
      timer.unref();
    };
    this.watches.set(key, watch);
    confirmed();
    schedule();
    return watch;
  }
}
