import { Injectable, Logger } from "@nestjs/common";
import { Socket } from "node:net";
import {
  SCRCPY_LOG_CONTEXT,
  type ActiveControlSocket,
} from "./scrcpy-attempt-host";
import {
  MAX_LIVE_POINTERS,
  SCRCPY_TOUCH_EVENT_BYTES,
} from "./scrcpy-control-codec";
import { ScrcpyControlDispatchError } from "./scrcpy-control-dispatch-error";
import {
  confirmScrcpyControlWrite,
  SCRCPY_CONTROL_DISPATCH_TIMEOUT_MS,
  ScrcpyControlQueue,
} from "./scrcpy-control-queue";

/**
 * Per-session scrcpy control state: the live control socket, sessions whose
 * capture runs without control, and messages queued across a reconnect.
 */
@Injectable()
export class ScrcpyControlRegistry {
  private readonly logger = new Logger(SCRCPY_LOG_CONTEXT);
  private readonly sockets = new Map<string, ActiveControlSocket>();
  private readonly unavailable = new Set<string>();
  private readonly queue = new ScrcpyControlQueue();
  /** The size each virtual display should have. A new capture starts at its first size. */
  private readonly displaySizes = new Map<string, Buffer>();

  get(sessionId: string) {
    return this.sockets.get(sessionId);
  }

  has(sessionId: string) {
    return this.sockets.has(sessionId);
  }

  set(sessionId: string, active: ActiveControlSocket) {
    this.sockets.set(sessionId, active);
  }

  delete(sessionId: string) {
    this.sockets.delete(sessionId);
  }

  isUnavailable(sessionId: string) {
    return this.unavailable.has(sessionId);
  }

  clearUnavailable(sessionId: string) {
    this.unavailable.delete(sessionId);
  }

  /** The capture runs without control: drop queued input instead of waiting. */
  markUnavailable(sessionId: string) {
    this.unavailable.add(sessionId);
    this.queue.discard(sessionId);
  }

  /** Forgets every piece of control state for a closed source. */
  forget(sessionId: string) {
    this.sockets.delete(sessionId);
    this.unavailable.delete(sessionId);
    this.queue.discard(sessionId);
  }

  /** Resizes a virtual display now, and again in each capture that replaces this one. */
  async resizeDisplay(sessionId: string, payload: Buffer) {
    this.displaySizes.set(sessionId, payload);
    await this.applyDisplaySize(sessionId);
  }

  /** scrcpy ignores a size until its capture runs, so each capture asks for it then. */
  async applyDisplaySize(sessionId: string) {
    const payload = this.displaySizes.get(sessionId);
    const active = this.sockets.get(sessionId);
    if (payload && active?.captureReady)
      await this.writePayloads(active, [payload]);
  }

  forgetDisplaySize(sessionId: string) {
    this.displaySizes.delete(sessionId);
  }

  isWritable(sessionId: string) {
    const active = this.sockets.get(sessionId);
    return Boolean(
      active && !active.socket.destroyed && active.socket.writable,
    );
  }

  /**
   * Writes to the live control socket, or queues the payloads when
   * `canQueue` says a control socket is expected to return.
   */
  write(
    sessionId: string,
    payloads: Buffer[],
    isPointerRelease: boolean,
    canQueue: () => boolean,
  ) {
    const active = this.sockets.get(sessionId);
    if (active && !active.socket.destroyed && active.socket.writable) {
      return this.writePayloads(active, payloads, undefined, isPointerRelease);
    }
    if (canQueue()) {
      return this.queue.enqueue(sessionId, payloads);
    }
    return false;
  }

  writePayloads(
    { socket }: ActiveControlSocket,
    payloads: Buffer[],
    expiresAt = Date.now() + SCRCPY_CONTROL_DISPATCH_TIMEOUT_MS,
    isPointerRelease = false,
    onSubmit?: () => void,
  ): Promise<true> {
    // Keep a multi-message command together at admission so expiry cannot
    // drop the up phase of a tap after its down phase was submitted.
    const payload =
      payloads.length === 1 ? payloads[0]! : Buffer.concat(payloads);
    return new Promise<true>((resolve, reject) => {
      const complete = (error?: Error | null) => {
        if (!error) {
          resolve(true);
        } else {
          reject(
            error instanceof ScrcpyControlDispatchError
              ? error
              : new ScrcpyControlDispatchError(
                  "control_outcome_unknown",
                  "Live control disconnected during dispatch. The outcome is unknown.",
                ),
          );
        }
      };
      if (socket.writeControlBefore) {
        socket.writeControlBefore(
          payload,
          expiresAt,
          !isPointerRelease,
          complete,
          onSubmit,
        );
      } else if (
        expiresAt <= Date.now() ||
        socket.destroyed ||
        !socket.writable ||
        (socket instanceof Socket &&
          socket.writableNeedDrain &&
          (!isPointerRelease ||
            socket.writableLength >=
              socket.writableHighWaterMark +
                MAX_LIVE_POINTERS * SCRCPY_TOUCH_EVENT_BYTES))
      ) {
        reject(
          new ScrcpyControlDispatchError(
            "control_not_dispatched",
            "Live control socket is unavailable or backed up.",
          ),
        );
      } else {
        confirmScrcpyControlWrite(
          expiresAt,
          (written) => {
            onSubmit?.();
            socket.write(payload, written);
          },
          complete,
        );
      }
    });
  }

  /** Dispatches messages queued while the control socket reconnected. */
  flush(sessionId: string) {
    const active = this.sockets.get(sessionId);
    if (!active || active.socket.destroyed || !active.socket.writable) {
      return;
    }

    const submitted = this.queue.flush(sessionId, (payloads, expiresAt) =>
      this.writePayloads(active, payloads, expiresAt),
    );
    if (submitted > 0) {
      this.logger.debug(
        `[scrcpy:${active.udid}:${sessionId}] dispatching ${submitted} queued control messages`,
      );
    }
  }
}
