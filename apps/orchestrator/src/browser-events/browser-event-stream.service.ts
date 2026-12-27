import type { LiveEventsToken } from '@rebroid/core/contracts/live-events';
import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { WebSocket } from '@fastify/websocket';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { randomUUID } from 'node:crypto';
import {
  refuseOversizedFrames,
  serverPushFrameLimit,
} from '../common/websocket-frame-limit';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import {
  BROWSER_FEEDS,
  type BrowserFeed,
  type BrowserGrant,
} from './contracts/browser-feed.port';
import {
  CHANGE_BUS,
  type ChangeBus,
  type ChangeReach,
  type ChangeTopic,
} from './contracts/change-bus.port';

/** `liveEventFrameSchema`, with the topics as the change bus names them. */
type LiveEventFrame =
  | { type: 'ready' }
  | { type: 'changed'; topic: ChangeTopic }
  | { type: 'event'; event: object }
  | { type: 'heartbeat'; at: string };

interface Authorization {
  grant: BrowserGrant;
  expiresAt: number;
}

interface OpenStream {
  readonly grant: BrowserGrant;
  end(code: number, reason: string): void;
  send(frame: LiveEventFrame): void;
  /** Opens the granted feeds whose feature is on and closes the others. */
  updateFeeds(): void;
}

const tokenTtlMs = 60_000;
const maxTokens = 10_000;
export const maxStreamsPerAccount = 50;
/** Enough for every stream of an account to open or renew at once. */
export const maxTokensPerAccount = 2 * maxStreamsPerAccount;
const maxPendingSocketBytes = 1024 * 1024;
const heartbeatMs = 15_000;

export const browserEventsPath = '/api/v1/events/ws';

const refusal = 'Live events are not authorized.';

const sameGrant = (left: BrowserGrant, right: BrowserGrant) =>
  left.userId === right.userId &&
  left.scope === right.scope &&
  left.feeds.length === right.feeds.length &&
  left.feeds.every((feed) => right.feeds.includes(feed));

/** The token of a `renew` frame, or null for anything else a client sends. */
const renewalToken = (data: unknown): string | null => {
  try {
    const frame = JSON.parse(String(data)) as {
      type?: unknown;
      token?: unknown;
    } | null;
    return frame?.type === 'renew' && typeof frame.token === 'string'
      ? frame.token
      : null;
  } catch {
    return null;
  }
};

/**
 * The one live stream of a browser tab. The web service asks for a short-lived
 * single-use token for its authorized account, the browser opens the WebSocket
 * with it, and sends a new one (`renew`) before that authorization expires.
 * Without one the stream ends, so an account that lost access is cut off at
 * the latest then; `revoke` does it at once. The stream is there whatever is
 * turned off: only the feed of a feature opens and closes with it.
 */
@Injectable()
export class BrowserEventStreamService implements OnModuleDestroy {
  private readonly logger = new Logger(BrowserEventStreamService.name);
  private readonly tokens = new Map<string, Authorization>();
  /** The same tokens by account, each account's oldest first. */
  private readonly tokensOf = new Map<string, Set<string>>();
  private readonly streams = new Map<string, Set<OpenStream>>();
  private readonly stopListening: () => void;
  private nextExpiry = Infinity;
  private stopped = false;

  constructor(
    private readonly features: FeatureFlagsService,
    @Inject(BROWSER_FEEDS) private readonly feeds: readonly BrowserFeed[],
    @Inject(CHANGE_BUS) changes: Pick<ChangeBus, 'subscribe'>,
  ) {
    const stopFeatures = features.subscribe(() => {
      for (const stream of this.openStreams()) stream.updateFeeds();
      this.announce('features', 'everyone');
    });
    const stopChanges = changes.subscribe((topic, reach) =>
      this.announce(topic, reach),
    );
    this.stopListening = () => {
      stopFeatures();
      stopChanges();
    };
  }

  onModuleDestroy() {
    // Requests are still served while the other modules stop.
    this.stopped = true;
    this.stopListening();
    this.tokens.clear();
    this.tokensOf.clear();
    for (const stream of this.openStreams()) {
      stream.end(1001, 'Rebroid is shutting down.');
    }
  }

  createToken({ userId, scope, feeds }: BrowserGrant): LiveEventsToken {
    const now = Date.now();
    this.purgeExpiredTokens(now);
    this.dropTokenOverLimit(userId);
    if (this.stopped || this.tokens.size >= maxTokens) {
      throw new ServiceUnavailableException(
        'Live events are temporarily unavailable.',
      );
    }
    const token = randomUUID();
    const expiresAt = now + tokenTtlMs;
    this.nextExpiry = Math.min(this.nextExpiry, expiresAt);
    this.tokens.set(token, { grant: { userId, scope, feeds }, expiresAt });
    const own = this.tokensOf.get(userId) ?? new Set();
    this.tokensOf.set(userId, own.add(token));
    return { token, expiresAt: new Date(expiresAt).toISOString() };
  }

  /** Ends the accounts' streams. A browser whose session is still good asks for a new token and is back at once. */
  revoke(userIds: readonly string[]) {
    for (const userId of new Set(userIds)) {
      for (const token of this.tokensOf.get(userId) ?? []) {
        this.dropToken(token);
      }
      for (const stream of [...(this.streams.get(userId) ?? [])]) {
        stream.end(1008, 'Live events were revoked.');
      }
    }
  }

  register(fastify: FastifyInstance) {
    fastify.get(
      browserEventsPath,
      { websocket: true },
      (socket: WebSocket, request: FastifyRequest) => {
        const url = new URL(request.url, 'http://localhost');
        const authorization = this.takeToken(
          url.searchParams.get('token') ?? '',
        );
        if (!authorization) {
          socket.close(1008, refusal);
          return;
        }
        const { userId } = authorization.grant;
        if ((this.streams.get(userId)?.size ?? 0) >= maxStreamsPerAccount) {
          socket.close(1013, 'Too many live streams are open.');
          return;
        }
        this.serve(socket, authorization);
      },
    );
  }

  private serve(socket: WebSocket, { grant, expiresAt }: Authorization) {
    const openFeeds = new Map<BrowserFeed, () => void>();
    let ended = false;
    const cleanup = () => {
      if (ended) return;
      ended = true;
      clearTimeout(expiry);
      clearInterval(heartbeat);
      this.remove(stream);
      for (const close of openFeeds.values()) close();
      openFeeds.clear();
    };
    const end = (code: number, reason: string) => {
      if (ended) return;
      cleanup();
      socket.close(code, reason);
    };
    const send = (frame: LiveEventFrame) => {
      if (ended || socket.readyState !== 1) return;
      if (socket.bufferedAmount > maxPendingSocketBytes) {
        end(1013, 'The live events consumer is too slow.');
        return;
      }
      socket.send(JSON.stringify(frame));
    };
    const openFeed = (feed: BrowserFeed) => {
      try {
        const close = feed.open(grant, (event) =>
          send({ type: 'event', event }),
        );
        // Its snapshot can be what ended a stream that was too slow.
        if (ended) close();
        else openFeeds.set(feed, close);
      } catch (error) {
        this.logger.error(
          `The live feed of ${feed.feature} failed.`,
          error instanceof Error ? error.stack : String(error),
        );
        end(1011, 'Live events failed.');
      }
    };
    const updateFeeds = () => {
      for (const feed of this.feeds) {
        if (ended) return;
        const wanted =
          grant.feeds.includes(feed.feature) &&
          this.features.isEnabled(feed.feature);
        const close = openFeeds.get(feed);
        if (wanted && !close) openFeed(feed);
        if (!wanted && close) {
          openFeeds.delete(feed);
          close();
        }
      }
    };
    const endAt = (deadline: number) =>
      setTimeout(
        () => end(1008, 'The live events authorization expired.'),
        Math.max(0, deadline - Date.now()),
      );
    const renew = (token: string) => {
      const renewal = this.takeToken(token);
      if (!renewal) {
        end(1008, refusal);
        return;
      }
      if (!sameGrant(renewal.grant, grant)) {
        // What the browser was sent depends on the grant, so it starts over.
        end(1012, 'The access to live events changed.');
        return;
      }
      clearTimeout(expiry);
      expiry = endAt(renewal.expiresAt);
    };

    const stream: OpenStream = { grant, end, send, updateFeeds };
    let expiry = endAt(expiresAt);
    const heartbeat = setInterval(
      () => send({ type: 'heartbeat', at: new Date().toISOString() }),
      heartbeatMs,
    );
    socket.once('close', cleanup);
    socket.once('error', cleanup);
    refuseOversizedFrames(socket, serverPushFrameLimit, cleanup);
    socket.on('message', (data) => {
      const token = ended ? null : renewalToken(data);
      if (token !== null) renew(token);
    });

    // The browser reads everything again on `ready`. The stream already hears
    // every change by then, so one can be read twice but none is missed.
    this.add(stream);
    send({ type: 'ready' });
    updateFeeds();
  }

  /** A frame names the topic and nothing else, so it tells no account about another's objects. */
  private announce(topic: ChangeTopic, reach: ChangeReach) {
    for (const { grant, send } of this.openStreams()) {
      if (
        reach === 'everyone' ||
        grant.scope === 'all' ||
        grant.userId === reach.ownerUserId
      )
        send({ type: 'changed', topic });
    }
  }

  private add(stream: OpenStream) {
    const { userId } = stream.grant;
    const streams = this.streams.get(userId) ?? new Set();
    this.streams.set(userId, streams.add(stream));
  }

  private remove(stream: OpenStream) {
    const { userId } = stream.grant;
    const streams = this.streams.get(userId);
    streams?.delete(stream);
    if (streams?.size === 0) this.streams.delete(userId);
  }

  /** A copy, because ending a stream removes it. */
  private openStreams() {
    return [...this.streams.values()].flatMap((streams) => [...streams]);
  }

  /** Every token works once, to open a stream or to renew one. */
  private takeToken(token: string): Authorization | null {
    const authorization = this.dropToken(token);
    return authorization && authorization.expiresAt > Date.now()
      ? authorization
      : null;
  }

  /** One account that asks without end gives up its own oldest token, and leaves the others theirs. */
  private dropTokenOverLimit(userId: string) {
    const own = this.tokensOf.get(userId);
    if (!own || own.size < maxTokensPerAccount) return;
    const [oldest] = own;
    this.dropToken(oldest);
  }

  private dropToken(token: string): Authorization | undefined {
    const authorization = this.tokens.get(token);
    if (!authorization) return undefined;
    this.tokens.delete(token);
    const { userId } = authorization.grant;
    const own = this.tokensOf.get(userId);
    own?.delete(token);
    if (own?.size === 0) this.tokensOf.delete(userId);
    return authorization;
  }

  private purgeExpiredTokens(now: number) {
    if (now < this.nextExpiry) return;
    this.nextExpiry = Infinity;
    for (const [token, { expiresAt }] of this.tokens) {
      if (expiresAt <= now) this.dropToken(token);
      else this.nextExpiry = Math.min(this.nextExpiry, expiresAt);
    }
  }
}
