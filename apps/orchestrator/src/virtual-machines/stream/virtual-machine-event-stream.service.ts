import {
  Injectable,
  type OnModuleDestroy,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import type { WebSocket } from '@fastify/websocket';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { randomUUID } from 'node:crypto';
import {
  refuseOversizedFrames,
  serverPushFrameLimit,
} from '../../common/websocket-frame-limit';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { ConsoleAutomationState } from '../console/automation/console-automation-state';
import type { VirtualMachineStreamTokenDto } from '../dto/inventory-stream.dto';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import type { Caller } from '../scope/caller';
import { ScopedFeed } from './scoped-feed';
import { VIRTUAL_MACHINES_FEATURE } from '../../feature-flags/feature-flag.registry';

interface SubscribeToken {
  caller: Caller;
  expiresAt: number;
}

const subscribeTokenTtlMs = 60_000;
const maxSubscribeTokens = 10_000;
const maxPendingSocketBytes = 1024 * 1024;
const heartbeatMs = 15_000;

export const virtualMachineStreamPath = '/api/v1/virtual-machines/events/ws';

/**
 * The live stream of the caller's machines and host states. Like the
 * automation run stream: the BFF asks for a short-lived single-use token for
 * its authorized caller, the browser opens the WebSocket with it, and the
 * stream ends when that authorization expires, so a user who lost access (or
 * signed out) is cut off at the latest then and has to ask again. It also
 * ends when `feature.virtual-machines` is turned off.
 */
@Injectable()
export class VirtualMachineEventStreamService implements OnModuleDestroy {
  private readonly tokens = new Map<string, SubscribeToken>();
  private readonly closers = new Set<(code: number, reason: string) => void>();
  private nextExpiry = Infinity;
  private readonly stopFlagWatch: () => void;

  constructor(
    private readonly model: InventoryReadModel,
    private readonly features: FeatureFlagsService,
    private readonly automation: ConsoleAutomationState,
  ) {
    this.stopFlagWatch = this.features.subscribe(() => {
      if (this.features.isEnabled(VIRTUAL_MACHINES_FEATURE)) return;
      for (const close of [...this.closers]) {
        close(1008, 'Virtual machines are turned off.');
      }
    });
  }

  onModuleDestroy() {
    this.stopFlagWatch();
    for (const close of [...this.closers]) {
      close(1001, 'Rebroid is shutting down.');
    }
  }

  createSubscribeToken(caller: Caller): VirtualMachineStreamTokenDto {
    this.features.assertEnabled(VIRTUAL_MACHINES_FEATURE);
    const now = Date.now();
    this.purgeExpiredTokens(now);
    if (this.tokens.size >= maxSubscribeTokens) {
      throw new ServiceUnavailableException(
        'Virtual machine stream token capacity is temporarily exhausted.',
      );
    }
    const token = randomUUID();
    const expiresAt = now + subscribeTokenTtlMs;
    this.nextExpiry = Math.min(this.nextExpiry, expiresAt);
    this.tokens.set(token, { caller, expiresAt });
    return { token, expiresAt: new Date(expiresAt).toISOString() };
  }

  register(fastify: FastifyInstance) {
    fastify.get(
      virtualMachineStreamPath,
      { websocket: true },
      (socket: WebSocket, request: FastifyRequest) => {
        const url = new URL(request.url, 'http://localhost');
        let subscription: SubscribeToken;
        try {
          subscription = this.consumeToken(url.searchParams.get('token') ?? '');
          this.features.assertEnabled(VIRTUAL_MACHINES_FEATURE);
        } catch (error) {
          socket.close(1008, 'Virtual machine stream is not authorized.');
          throw error;
        }
        this.serve(socket, subscription);
      },
    );
  }

  private serve(socket: WebSocket, subscription: SubscribeToken) {
    let cleanedUp = false;
    let heartbeat: NodeJS.Timeout | null = null;
    let unsubscribe: (() => void) | null = null;
    const cleanup = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      clearTimeout(expiry);
      if (heartbeat) clearInterval(heartbeat);
      unsubscribe?.();
      this.closers.delete(end);
    };
    const end = (code: number, reason: string) => {
      cleanup();
      socket.close(code, reason);
    };
    const send = (payload: unknown) => {
      if (cleanedUp || socket.readyState !== 1) return;
      if (socket.bufferedAmount > maxPendingSocketBytes) {
        end(1013, 'Virtual machine stream consumer is too slow.');
        return;
      }
      socket.send(JSON.stringify(payload));
    };
    const expiry = setTimeout(
      () => end(1008, 'Virtual machine stream authorization expired.'),
      Math.max(0, subscription.expiresAt - Date.now()),
    );
    this.closers.add(end);
    socket.once('close', cleanup);
    socket.once('error', cleanup);
    refuseOversizedFrames(socket, serverPushFrameLimit, cleanup);

    // Subscribe and take the snapshot in one turn, so no change falls between them.
    const feed = new ScopedFeed(subscription.caller, this.model);
    const stopModel = this.model.subscribe((event) => {
      for (const translated of feed.translate(event)) {
        send({ type: 'event', event: translated });
      }
    });
    const stopAutomation = this.automation.subscribe((ref, view) => {
      for (const translated of feed.console(ref, view)) {
        send({ type: 'event', event: translated });
      }
    });
    unsubscribe = () => {
      stopModel();
      stopAutomation?.();
    };
    const { hosts, machines } = this.model.snapshotAll();
    send({
      type: 'event',
      event: feed.snapshot(hosts, machines, this.automation.activeViews()),
    });
    heartbeat = setInterval(
      () => send({ type: 'heartbeat', at: new Date().toISOString() }),
      heartbeatMs,
    );
  }

  private consumeToken(token: string): SubscribeToken {
    const subscription = this.tokens.get(token);
    this.tokens.delete(token);
    if (!subscription || subscription.expiresAt <= Date.now()) {
      throw new UnauthorizedException(
        'Virtual machine stream token is invalid or expired.',
      );
    }
    return subscription;
  }

  private purgeExpiredTokens(now: number) {
    if (now < this.nextExpiry) return;
    this.nextExpiry = Infinity;
    for (const [token, subscription] of this.tokens) {
      if (subscription.expiresAt <= now) {
        this.tokens.delete(token);
      } else {
        this.nextExpiry = Math.min(this.nextExpiry, subscription.expiresAt);
      }
    }
  }
}
