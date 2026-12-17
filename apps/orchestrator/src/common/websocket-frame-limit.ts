/** Upper bound for any WebSocket frame the server accepts (the library limit). */
export const websocketMaxPayload = 512 * 1024;

/** Frame limit for streams that expect no client frames beyond control traffic. */
export const serverPushFrameLimit = 1024;

interface FrameSocket {
  on(
    event: 'message',
    listener: (data: Buffer | ArrayBuffer | Buffer[]) => void,
  ): unknown;
  close(code: number, reason: string): void;
}

const frameLength = (data: Buffer | ArrayBuffer | Buffer[]) => {
  if (Array.isArray(data))
    return data.reduce((total, part) => total + part.length, 0);
  return data instanceof ArrayBuffer ? data.byteLength : data.length;
};

/**
 * Enforces a route's own client-frame limit: a larger frame ends the
 * connection with 1009 (message too big) after `onRefuse` released its state.
 */
export const refuseOversizedFrames = (
  socket: FrameSocket,
  limit: number,
  onRefuse: () => void,
) => {
  socket.on('message', (data) => {
    if (frameLength(data) <= limit) return;
    onRefuse();
    socket.close(1009, 'Message too big.');
  });
};
