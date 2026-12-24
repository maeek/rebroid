import { waitForOperation } from '../../common/wait-for-operation';

/**
 * Selkies refuses a second stream from the same address within 500 ms, and all
 * streams of a workspace reach it from the address of the stream relay.
 */
const pauseMs = 700;

/** Keeps the streams that people open at the same moment apart, in the order they came. */
export class WorkspaceStreamTurns {
  /** When the next stream of each workspace may open. */
  private readonly next = new Map<string, number>();

  /** Waits until a stream of the workspace may open. Fails when the signal aborts first. */
  async take(workspaceId: string, signal: AbortSignal): Promise<void> {
    signal.throwIfAborted();
    const now = Date.now();
    const turn = Math.max(now, this.next.get(workspaceId) ?? 0);
    this.next.set(workspaceId, turn + pauseMs);
    if (turn === now) return;
    let timer: NodeJS.Timeout | undefined;
    const wait = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, turn - now);
    });
    try {
      await waitForOperation(wait, signal);
    } finally {
      clearTimeout(timer);
    }
  }

  forget(workspaceId: string) {
    this.next.delete(workspaceId);
  }
}
