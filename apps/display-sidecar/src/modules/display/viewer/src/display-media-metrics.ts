import { summarizeFrameGaps } from "./frame-gap-metrics.js";

function percentile(
  values: number[],
  percentileValue: number,
): number | undefined {
  if (values.length === 0) {
    return undefined;
  }
  const sorted = [...values].sort((left, right) => left - right);
  const index = Math.max(
    0,
    Math.min(sorted.length - 1, Math.ceil(sorted.length * percentileValue) - 1),
  );
  return sorted[index];
}

export class DisplayMediaMetrics {
  private readonly totals = {
    bytes: 0,
    receivedFrames: 0,
    decodedFrames: 0,
    drawnFrames: 0,
  };
  private previousTotals = { ...this.totals };
  private lastSampleAt: number;
  private lastArrivalAt: number | null = null;
  private lastReceivedPtsUs: number | null = null;
  private lastDrawAt: number | null = null;
  private sourceAdvancedSinceDraw = false;
  private readonly networkJitterMs: number[] = [];
  private readonly frameGapsMs: number[] = [];

  constructor(now: number) {
    this.lastSampleAt = now;
  }

  startSampling(now: number): void {
    this.lastSampleAt = now;
  }

  resetArrivalTiming(): void {
    this.lastArrivalAt = null;
    this.lastReceivedPtsUs = null;
  }

  recordWireBytes(bytes: number): void {
    this.totals.bytes += bytes;
  }

  recordVideoArrival(arrivalAt: number, timestampUs: number): void {
    this.totals.receivedFrames += 1;
    this.sourceAdvancedSinceDraw = true;
    if (this.lastArrivalAt !== null && this.lastReceivedPtsUs !== null) {
      const sourceGapMs =
        Math.max(0, timestampUs - this.lastReceivedPtsUs) / 1_000;
      this.networkJitterMs.push(
        Math.abs(arrivalAt - this.lastArrivalAt - sourceGapMs),
      );
    }
    this.lastArrivalAt = arrivalAt;
    this.lastReceivedPtsUs = timestampUs;
  }

  recordVideoDecode(): void {
    this.totals.decodedFrames += 1;
  }

  recordVideoDraw(drawnAt: number): void {
    this.totals.drawnFrames += 1;
    if (this.sourceAdvancedSinceDraw && this.lastDrawAt !== null) {
      const gap = drawnAt - this.lastDrawAt;
      this.frameGapsMs.push(gap);
    }
    this.sourceAdvancedSinceDraw = false;
    this.lastDrawAt = drawnAt;
  }

  sample(now: number) {
    const seconds = Math.max((now - this.lastSampleAt) / 1_000, 0.001);
    const drawnFps =
      (this.totals.drawnFrames - this.previousTotals.drawnFrames) / seconds;
    return {
      receivedFps:
        (this.totals.receivedFrames - this.previousTotals.receivedFrames) /
        seconds,
      decodedFps:
        (this.totals.decodedFrames - this.previousTotals.decodedFrames) /
        seconds,
      drawnFps,
      presentedFps: drawnFps,
      wireBitrateMbps:
        ((this.totals.bytes - this.previousTotals.bytes) * 8) /
        seconds /
        1_000_000,
      ...summarizeFrameGaps(this.frameGapsMs),
      networkInterArrivalJitterP95Ms: percentile(this.networkJitterMs, 0.95),
    };
  }

  finishSample(now: number): void {
    this.previousTotals = { ...this.totals };
    this.lastSampleAt = now;
    this.networkJitterMs.length = 0;
    this.frameGapsMs.length = 0;
  }
}
