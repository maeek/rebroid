import type { WebSocket } from "ws";
import { CLOSE_GRACE_MS } from "./relay-bytes";

/** Takes the next message only when the one before has left this process. */
const forward = (from: WebSocket, to: WebSocket) => {
  let pending = 0;
  from.on("message", (data, isBinary) => {
    pending += 1;
    to.send(data, { binary: isBinary }, () => {
      pending -= 1;
      if (pending === 0) from.resume();
    });
    if (to.bufferedAmount > 0) from.pause();
  });
  from.resume();
};

const CLOSED_NORMALLY = 1000;
const CLOSED_WITHOUT_CODE = 1005;
const BROKE_OFF = 1006;
const INTERNAL_ERROR = 1011;

/** The code to close the other end with. Two codes only say how an end closed and are never sent. */
const passedOn = (code: number) => {
  if (code === CLOSED_WITHOUT_CODE) return CLOSED_NORMALLY;
  return code === BROKE_OFF ? INTERNAL_ERROR : code;
};

/** Passes messages both ways until either end closes, then closes the other. */
export const relayMessages = (
  caller: WebSocket,
  target: WebSocket,
  onClosed: () => void,
) => {
  const ends = [caller, target];
  let open = ends.length;
  let grace: NodeJS.Timeout | undefined;
  for (const end of ends) {
    // `close` follows every error.
    end.on("error", () => undefined);
    end.once("close", (code) => {
      grace ??= setTimeout(() => {
        for (const other of ends) other.terminate();
      }, CLOSE_GRACE_MS);
      for (const other of ends) other.close(passedOn(code));
      open -= 1;
      if (open > 0) return;
      clearTimeout(grace);
      onClosed();
    });
  }
  forward(caller, target);
  forward(target, caller);
};
