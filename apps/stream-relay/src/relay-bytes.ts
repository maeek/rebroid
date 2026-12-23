import type { Duplex } from "node:stream";

/** How long either end may take to flush its last bytes once the other is gone. */
export const CLOSE_GRACE_MS = 500;

/** Reads on only when everything read before has left this process. */
const forward = (from: Duplex, to: Duplex) => {
  let pending = 0;
  from.on("data", (chunk: Buffer) => {
    if (!to.writable) return;
    pending += 1;
    to.write(chunk, () => {
      pending -= 1;
      if (pending === 0) from.resume();
    });
    if (to.writableLength > 0) from.pause();
  });
  from.resume();
};

/** Copies bytes both ways until either end closes, then closes the other. */
export const relayBytes = (
  caller: Duplex,
  target: Duplex,
  onClosed: () => void,
) => {
  const ends = [caller, target];
  let open = ends.length;
  let grace: NodeJS.Timeout | undefined;
  const closeBoth = () => {
    grace ??= setTimeout(() => {
      for (const end of ends) end.destroy();
    }, CLOSE_GRACE_MS);
    for (const end of ends) end.end();
  };
  for (const end of ends) {
    end.on("error", closeBoth);
    end.once("end", closeBoth);
    end.once("close", () => {
      closeBoth();
      open -= 1;
      if (open > 0) return;
      clearTimeout(grace);
      onClosed();
    });
  }
  forward(caller, target);
  forward(target, caller);
};
