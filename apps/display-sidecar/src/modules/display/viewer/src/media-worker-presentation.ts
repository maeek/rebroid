import { resetAudioTimeline } from "./media-worker-audio.js";
import {
  avSyncBoundUs,
  clearFirstFrameTimer,
  livePresentation,
  startupPresentation,
  type MediaWorkerContext,
} from "./media-worker-context.js";

export function discardPresentationFrame(context: MediaWorkerContext): void {
  context.presentation.queue.shift()!.frame.close();
  context.stats.presentationDroppedFrames += 1;
}

export function resetPresentationLimits(context: MediaWorkerContext): void {
  context.presentation.limits = startupPresentation;
  context.presentation.firstDecodedAt = undefined;
}

export function queueDecodedFrame(
  context: MediaWorkerContext,
  frame: VideoFrame,
  decodedAt: number,
  sequence: number,
): void {
  const state = context.presentation;
  const playheadUs = context.audio.playheadUs;
  if (playheadUs !== null && frame.timestamp < playheadUs - avSyncBoundUs) {
    context.stats.presentationDroppedFrames += 1;
    frame.close();
    return;
  }
  if (playheadUs !== null && frame.timestamp > playheadUs + avSyncBoundUs) {
    resetAudioTimeline(context);
  }
  state.firstDecodedAt ??= decodedAt;
  // Let the first burst play out on consecutive repaints. Tightening the
  // bounds while it is still queued would discard its remaining frames.
  if (
    state.queue.length === 0 &&
    decodedAt - state.firstDecodedAt >= startupPresentation.ageMs
  ) {
    state.limits = livePresentation;
  }
  if (state.queue.length >= state.limits.frames) {
    discardPresentationFrame(context);
  }
  state.queue.push({ frame, decodedAt, sequence });
  scheduleRender(context);
}

function scheduleRender(context: MediaWorkerContext): void {
  const { connection, presentation, scope } = context;
  if (
    !connection.demand ||
    presentation.renderHandle ||
    presentation.queue.length === 0
  ) {
    return;
  }
  const expectedGeneration = connection.generation;
  const callback = () => {
    if (
      expectedGeneration !== connection.generation ||
      !connection.demand ||
      connection.closing
    )
      return;
    presentation.renderHandle = 0;
    drawPendingFrame(context);
    scheduleRender(context);
  };
  if (scope.requestAnimationFrame) {
    presentation.renderHandle = scope.requestAnimationFrame(callback);
  } else {
    presentation.renderHandle = setTimeout(callback, 16) as unknown as number;
  }
}

function cancelRender(context: MediaWorkerContext): void {
  const { presentation, scope } = context;
  if (!presentation.renderHandle) return;
  if (scope.cancelAnimationFrame && scope.requestAnimationFrame) {
    scope.cancelAnimationFrame(presentation.renderHandle);
  } else {
    clearTimeout(presentation.renderHandle);
  }
  presentation.renderHandle = 0;
}

export function closePresentationQueue(context: MediaWorkerContext): void {
  cancelRender(context);
  for (const { frame } of context.presentation.queue.splice(0)) frame.close();
}

function discardStaleFrames(context: MediaWorkerContext, now: number): void {
  const { queue, limits } = context.presentation;
  const playheadUs = context.audio.playheadUs;
  const newest = queue.at(-1);
  while (queue.length > 1 && newest) {
    const oldest = queue[0]!;
    if (
      now - oldest.decodedAt <= limits.ageMs &&
      newest.frame.timestamp - oldest.frame.timestamp <= limits.ageMs * 1_000 &&
      (playheadUs === null ||
        oldest.frame.timestamp >= playheadUs - avSyncBoundUs)
    )
      break;
    discardPresentationFrame(context);
  }
}

function markFramePresented(context: MediaWorkerContext): void {
  const { connection } = context;
  if (!connection.hasFrameInGeneration) {
    connection.hasFrame = true;
    connection.reconnectAttempt = 0;
    context.post({ type: "first-frame" });
  }
  connection.hasFrameInGeneration = true;
  connection.reconnectAttempt = 0;
  connection.profileConflictRetries = 0;
  clearFirstFrameTimer(context);
}

function drawPendingFrame(context: MediaWorkerContext): void {
  const state = context.presentation;
  discardStaleFrames(context, performance.now());
  const pending = state.queue.shift();
  if (!pending || !state.canvas || !state.renderer) {
    pending?.frame.close();
    return;
  }
  const frameWidth = pending.frame.displayWidth || pending.frame.codedWidth;
  const frameHeight = pending.frame.displayHeight || pending.frame.codedHeight;
  state.renderer.draw(pending.frame, frameWidth, frameHeight);
  if (state.width !== frameWidth || state.height !== frameHeight) {
    state.width = frameWidth;
    state.height = frameHeight;
    context.post({
      type: "resolution",
      width: state.width,
      height: state.height,
    });
  }
  const drawnAt = performance.now();
  context.stats.displaySizePresentation.present(
    { width: frameWidth, height: frameHeight },
    performance.timeOrigin + drawnAt,
  );
  const timestampUs = pending.frame.timestamp;
  pending.frame.close();
  context.stats.intervalMetrics.recordVideoDraw(
    drawnAt,
    pending.decodedAt,
    timestampUs,
  );
  context.stats.highestPresentedSequence = pending.sequence;
  markFramePresented(context);
}
