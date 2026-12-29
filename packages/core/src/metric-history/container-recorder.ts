import type { MetricRange } from "../contracts/metric-values";
import type {
  ContainerMetrics,
  ContainerUsageNow,
  MetricSettings,
} from "../contracts/metrics";
import {
  containerMetricColumns,
  containerMetricTable,
  containerUsageBetween,
  type ContainerMetricColumn,
  type ContainerReading,
} from "./container-usage";
import { historyWindow, maxGapSecondsOf } from "./history-window";
import { MetricSamples, type MetricDatabase } from "./metric-samples";
import { startSampling } from "./sampling-timer";

export interface ContainerSource {
  list(): Promise<{ id: string; names: string[] }[]>;
  /** Measures every running container. */
  measure(): Promise<ContainerReading[]>;
}

/** After the host, so that the two do not work at the same moment. */
const offsetMs = 10_000;

/** What the samples of a container are kept under. */
export const containerSubject = ({
  names,
  id,
}: {
  names: string[];
  id: string;
}) => names[0] ?? id;

/**
 * Measures the running containers of one engine, and keeps what it finds under
 * the name of the container: an update or `docker compose up` makes another
 * container, and its graph goes on.
 */
export class ContainerRecorder {
  private readonly samples: MetricSamples<ContainerMetricColumn>;
  private latest: { at: number; readings: Map<string, ContainerReading> } = {
    at: 0,
    readings: new Map(),
  };

  constructor(
    database: MetricDatabase,
    /** Read for each measurement, as an administrator can change them. */
    private readonly settings: () => MetricSettings,
    private readonly source: ContainerSource,
  ) {
    this.samples = new MetricSamples(
      database,
      containerMetricTable,
      containerMetricColumns,
    );
  }

  /** Measures as often as the settings say until the returned function is called. */
  start(onError: (error: unknown) => void): () => void {
    return startSampling(
      () => this.settings().sampleSeconds * 1_000,
      offsetMs,
      () => this.sample().catch(onError),
    );
  }

  async sample(now = new Date()): Promise<void> {
    const at = Math.floor(now.getTime() / 1_000);
    const settings = this.settings();
    try {
      const [readings, containers] = await Promise.all([
        this.source.measure(),
        this.source.list(),
      ]);
      const names = new Map(
        containers.map((row) => [row.id, containerSubject(row)]),
      );
      const previous = this.latest.readings;
      this.latest = {
        at: Date.now(),
        readings: new Map(readings.map((row) => [row.id, row])),
      };
      await this.samples.add(
        at,
        new Map(
          readings.flatMap((reading) => {
            const name = names.get(reading.id);
            return name === undefined
              ? []
              : [
                  [
                    name,
                    containerUsageBetween(
                      previous.get(reading.id),
                      reading,
                      maxGapSecondsOf(settings.sampleSeconds),
                    ),
                  ] as const,
                ];
          }),
        ),
        settings,
      );
    } finally {
      // Also while the engine is away.
      await this.samples.prune(at, settings.retentionDays);
    }
  }

  /** What each running container used lately. */
  usage(): ContainerUsageNow[] {
    const currentForMs = maxGapSecondsOf(this.settings().sampleSeconds) * 1_000;
    if (Date.now() - this.latest.at > currentForMs) return [];
    return [...this.latest.readings.values()].map(
      ({ id, cpuUsagePercent, memoryUsageBytes }) => ({
        id,
        cpuPercent: cpuUsagePercent,
        memoryBytes: memoryUsageBytes,
      }),
    );
  }

  async metrics(name: string, range: MetricRange): Promise<ContainerMetrics> {
    const now = new Date();
    const { sampleSeconds, retentionDays, keepHistory } = this.settings();
    const window = historyWindow(range, now, sampleSeconds);
    return {
      from: new Date(window.from * 1_000).toISOString(),
      to: now.toISOString(),
      bucketSeconds: window.bucketSeconds,
      retentionDays,
      sampleSeconds,
      keepsHistory: keepHistory,
      ...(await this.samples.read(name, window)),
    };
  }
}
