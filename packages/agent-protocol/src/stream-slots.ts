import type { ClientHttp2Session, ClientHttp2Stream } from "node:http2";
import { MAX_STREAMS } from "./limits";
import { AgentLinkError } from "./types";

/**
 * The places for streams on one connection. Who finds none waits here and not
 * in HTTP/2, which would send the next stream right behind the reset of
 * another. Node's server counts a reset stream until its next turn of the
 * event loop, so an agent with no place left refuses the one that follows.
 */
export class StreamSlots {
  #taken = 0;
  /** Streams this end reset, until the agent answered a ping sent after that. */
  #reset = 0;
  #isAsking = false;
  /** In the order they came. */
  readonly #waiting = new Set<(error?: AgentLinkError) => void>();

  constructor(private readonly session: ClientHttp2Session) {
    session.once("close", () => {
      // Their streams were never opened, so nothing ran.
      for (const settle of this.#waiting) {
        settle(new AgentLinkError("not-connected"));
      }
    });
  }

  /** Resolves with a place taken, which `freeAfter` gives back. */
  async take(endsAtMs: number, signal?: AbortSignal): Promise<void> {
    if (this.#taken < MAX_STREAMS) {
      this.#taken += 1;
      return;
    }
    await new Promise<void>((resolve, reject) => {
      const finish = (end: () => void) => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        this.#waiting.delete(settle);
        end();
      };
      const settle = (error?: AgentLinkError) =>
        finish(() => (error ? reject(error) : resolve()));
      const onAbort = () => finish(() => reject(signal?.reason as Error));
      const timer =
        endsAtMs === Infinity
          ? undefined
          : setTimeout(
              () => settle(new AgentLinkError("timeout")),
              endsAtMs - performance.now(),
            );
      signal?.addEventListener("abort", onAbort, { once: true });
      this.#waiting.add(settle);
    });
  }

  freeAfter(stream: ClientHttp2Stream): void {
    stream.once("close", () => {
      // The agent ended it, so it no longer counts it when the next one arrives.
      if (!stream.rstCode) {
        this.#free(1);
        return;
      }
      this.#reset += 1;
      this.#ask();
    });
  }

  #free(count: number): void {
    this.#taken -= count;
    for (const settle of this.#waiting) {
      if (this.#taken >= MAX_STREAMS) return;
      this.#taken += 1;
      settle();
    }
  }

  /** One ping for all streams that were reset together. */
  #ask(): void {
    if (this.#isAsking) return;
    this.#isAsking = true;
    // Node writes a reset in the next turn, and would put the ping before it.
    setImmediate(() => {
      const count = this.#reset;
      this.#reset = 0;
      if (this.session.destroyed) return;
      this.session.ping(() => {
        this.#isAsking = false;
        this.#free(count);
        if (this.#reset > 0) this.#ask();
      });
    });
  }
}
