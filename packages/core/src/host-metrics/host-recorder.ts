import type { MetricRange } from "../contracts/metric-values";
import type {
  HostMetrics,
  HostUsage,
  MetricSettings,
} from "../contracts/metrics";
import {
  historyWindow,
  maxGapSecondsOf,
} from "../metric-history/history-window";
import {
  MetricSamples,
  type MetricDatabase,
} from "../metric-history/metric-samples";
import { startSampling } from "../metric-history/sampling-timer";
import type { HostReading } from "./host-reading";
import {
  hostMetricColumns,
  hostMetricTable,
  hostUsageBetween,
  type HostMetricColumn,
} from "./host-usage";
import { readHost } from "./read-host";

/** A database holds the samples of one host: the one it is on. */
const subject = "host";

/** Measures the host it runs on, and keeps what it finds. */
export class HostRecorder {
  private readonly samples: MetricSamples<HostMetricColumn>;
  private reading: HostReading | undefined;
  private usage: HostUsage | undefined;

  constructor(
    database: MetricDatabase,
    /** Read for each measurement, as an administrator can change them. */
    private readonly settings: () => MetricSettings,
    private readonly read: () => Promise<HostReading> = () => readHost(),
  ) {
    this.samples = new MetricSamples(
      database,
      hostMetricTable,
      hostMetricColumns,
    );
  }

  /** Measures as often as the settings say until the returned function is called. */
  start(onError: (error: unknown) => void): () => void {
    // The first of the two readings that a share of CPU needs.
    void this.read().then(
      (reading) => (this.reading ??= reading),
      () => undefined,
    );
    return startSampling(
      () => this.settings().sampleSeconds * 1_000,
      0,
      () => this.sample().catch(onError),
    );
  }

  async sample(now = new Date()): Promise<void> {
    const at = Math.floor(now.getTime() / 1_000);
    const reading = await this.read();
    const settings = this.settings();
    const usage = hostUsageBetween(
      this.reading,
      reading,
      new Date(),
      maxGapSecondsOf(settings.sampleSeconds),
    );
    this.reading = reading;
    this.usage = usage;
    await this.samples.add(at, new Map([[subject, usage]]), settings);
    await this.samples.prune(at, settings.retentionDays);
  }

  async metrics(range: MetricRange): Promise<HostMetrics> {
    const now = new Date();
    const { sampleSeconds, retentionDays, keepHistory } = this.settings();
    const window = historyWindow(range, now, sampleSeconds);
    const currentForMs = maxGapSecondsOf(sampleSeconds) * 1_000;
    const { usage } = this;
    const isCurrent =
      usage && now.getTime() - Date.parse(usage.measuredAt) <= currentForMs;
    return {
      from: new Date(window.from * 1_000).toISOString(),
      to: now.toISOString(),
      bucketSeconds: window.bucketSeconds,
      retentionDays,
      sampleSeconds,
      keepsHistory: keepHistory,
      state: isCurrent ? "measured" : "waiting",
      now: isCurrent ? usage : null,
      ...(await this.samples.read(subject, window)),
    };
  }
}
