import type { ScrcpyMediaSinkSnapshot } from "../scrcpy/scrcpy.types";

export function createRelayMetricsSampler(startedAt = Date.now()) {
  let previousAt = startedAt;
  let previousFrames = 0;

  return (snapshot: ScrcpyMediaSinkSnapshot, sampledAt: number) => {
    const elapsedSeconds = Math.max((sampledAt - previousAt) / 1_000, 0.001);
    const sourceFps =
      (snapshot.sourceVideoFrames - previousFrames) / elapsedSeconds;
    previousAt = sampledAt;
    previousFrames = snapshot.sourceVideoFrames;

    return {
      sourceFps,
      droppedFrames: snapshot.video.droppedFrames,
      queueDepthMs: snapshot.video.queueDepthMs,
      relayP95Ms: snapshot.scrcpyReadToSinkWriteP95Ms,
    };
  };
}
