import type { AgentLog } from '@rebroid/agent-protocol';
import { EngineError } from '../contracts/engine-error';
import type { EnginePorts } from '../contracts/engine-ports';
import type { LocalEngine } from '../engine/local-engine';
import {
  EngineEvents,
  engineTopics,
  type EngineTopic,
} from '../inventory/engine-events';
import { openEngineEvents } from '../inventory/local-engine-source';
import type { EngineFrame } from './engine-frames';

/** Changes within one of these are told together. */
const TICK_MS = 1_000;
const PING_EVERY_MS = 5_000;
const PING_TIMEOUT_MS = 5_000;

export interface EngineFeedOptions {
  hostId: string;
  engine: LocalEngine;
  ports: Pick<EnginePorts, 'system'>;
  log: AgentLog;
}

/** Tells one reader how the engine is and which lists may have changed, until the signal ends it. */
export const engineFeed =
  ({ hostId, engine, ports, log }: EngineFeedOptions) =>
  (send: (frame: EngineFrame) => void, signal: AbortSignal): void => {
    if (signal.aborted) return;
    const events = new EngineEvents(openEngineEvents(engine), {
      log: (message) => log.info(message),
      warn: (message) => log.warn(message),
    });
    /** Which event stream is open; null while none is. */
    let stream: string | null = null;
    const versions = new Map<EngineTopic, string | null>();
    const changed = new Set<EngineTopic>();
    let toldState: string | null = null;
    let isConnected = false;
    let isChecking = false;
    let isCheckDue = true;
    let checkedAt = 0;

    const tellState = (frame: EngineFrame) => {
      const state = JSON.stringify(frame);
      if (signal.aborted || state === toldState) return;
      toldState = state;
      send(frame);
    };

    const check = async () => {
      isChecking = true;
      isCheckDue = false;
      try {
        // Gives up on an engine that is silent, and closes the request.
        await engine.read(
          (abortSignal) =>
            // Dockerode forwards abortSignal but its published ping options omit it.
            (engine.docker.ping as (options: object) => Promise<unknown>).call(
              engine.docker,
              { abortSignal },
            ),
          'Ping Docker API',
          {
            signal: AbortSignal.any([
              signal,
              AbortSignal.timeout(PING_TIMEOUT_MS),
            ]),
          },
        );
        const info = await ports.system.info(hostId, signal);
        isConnected = true;
        tellState({ type: 'engine', state: 'connected', info });
        // It answers, but does not say what changes.
        if (!events.isWatching)
          for (const topic of engineTopics) changed.add(topic);
      } catch (error) {
        isConnected = false;
        const { message } =
          error instanceof EngineError ? error : new EngineError('unavailable');
        tellState({ type: 'engine', state: 'unreachable', message });
      } finally {
        checkedAt = performance.now();
        isChecking = false;
      }
    };

    const tick = () => {
      const current = events.version([]);
      if (current !== stream) isCheckDue = true;
      stream = current;
      // A new stream has new versions for every topic: what happened before it was missed.
      if (stream !== null) {
        for (const topic of engineTopics) {
          const version = events.version([topic]);
          if (versions.get(topic) !== version) changed.add(topic);
          versions.set(topic, version);
        }
      }
      const isPingDue =
        (stream === null || !isConnected) &&
        performance.now() - checkedAt >= PING_EVERY_MS;
      if (!isChecking && (isCheckDue || isPingDue)) void check();
      // The state comes first.
      if (toldState === null || changed.size === 0) return;
      send({ type: 'changed', topics: [...changed] });
      changed.clear();
    };

    const timer = setInterval(tick, TICK_MS);
    signal.addEventListener(
      'abort',
      () => {
        clearInterval(timer);
        events.stop();
      },
      { once: true },
    );
    events.start();
    tick();
  };
