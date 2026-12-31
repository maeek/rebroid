import type { MetricRange } from "../contracts/metric-values";
import type { MachineMetrics, MetricSettings } from "../contracts/metrics";
import type { MachineStats } from "../virtual-machines/stats";
import { historyWindow, maxGapSecondsOf } from "./history-window";
import {
  machineMetricColumns,
  machineMetricTable,
  machineMetricUnits,
  machineSubjectTable,
  machineUsageBetween,
  type MachineMetricColumn,
  type MachineReading,
} from "./machine-usage";
import { MetricSamples, type MetricDatabase } from "./metric-samples";
import { startSampling } from "./sampling-timer";

export interface MachineSource {
  /** Measures every running machine, in one call. */
  measure(): Promise<MachineReading[]>;
}

/** After the host and its containers, so that they do not work at the same moment. */
const offsetMs = 20_000;

/** Measures the running virtual machines of one libvirt, and keeps what it finds. */
export class MachineRecorder {
  private readonly samples: MetricSamples<MachineMetricColumn>;
  private readonly subjects = new Map<string, number>();
  private latest = new Map<string, MachineStats>();

  constructor(
    private readonly database: MetricDatabase,
    /** Read for each measurement, as an administrator can change them. */
    private readonly settings: () => MetricSettings,
    private readonly source: MachineSource,
  ) {
    this.samples = new MetricSamples(
      database,
      machineMetricTable,
      machineMetricColumns,
      machineMetricUnits,
    );
  }

  /**
   * Measures as often as the settings say until the returned function is
   * called. The next measurement waits for the end of the one before.
   */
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
      const readings = await this.source.measure();
      const previous = this.latest;
      this.latest = new Map(readings.map(({ uuid, stats }) => [uuid, stats]));
      if (!settings.keepHistory) return;
      const subjects = await this.numbered(readings.map(({ uuid }) => uuid));
      await this.samples.add(
        at,
        new Map(
          readings.map(({ uuid, stats }) => [
            subjects.get(uuid)!,
            machineUsageBetween(
              previous.get(uuid),
              stats,
              maxGapSecondsOf(settings.sampleSeconds),
            ),
          ]),
        ),
        settings,
      );
    } finally {
      // Also while libvirt is away.
      await this.samples.prune(at, settings.retentionDays);
    }
  }

  async metrics(uuid: string, range: MetricRange): Promise<MachineMetrics> {
    const now = new Date();
    const { sampleSeconds, retentionDays, keepHistory } = this.settings();
    const window = historyWindow(range, now, sampleSeconds);
    // Numbers start at 1, so a machine that was never measured has no samples.
    const subject = (await this.known([uuid])).get(uuid) ?? 0;
    return {
      from: new Date(window.from * 1_000).toISOString(),
      to: now.toISOString(),
      bucketSeconds: window.bucketSeconds,
      retentionDays,
      sampleSeconds,
      keepsHistory: keepHistory,
      state: "measured",
      ...(await this.samples.read(subject, window)),
    };
  }

  /**
   * The numbers of the machines, with one for each that is new. A number stays
   * when its last sample is gone, so it never comes to mean another machine.
   */
  private async numbered(uuids: string[]): Promise<Map<string, number>> {
    const fresh = uuids.filter((uuid) => !this.subjects.has(uuid));
    if (fresh.length)
      await this.database.query(
        `INSERT OR IGNORE INTO ${machineSubjectTable} (uuid)
         VALUES ${fresh.map(() => "(?)").join(", ")}`,
        fresh,
      );
    return this.known(uuids);
  }

  private async known(uuids: string[]): Promise<Map<string, number>> {
    const unread = uuids.filter((uuid) => !this.subjects.has(uuid));
    if (unread.length) {
      const rows = await this.database.query<{ id: number; uuid: string }>(
        `SELECT id, uuid FROM ${machineSubjectTable}
         WHERE uuid IN (${unread.map(() => "?").join(", ")})`,
        unread,
      );
      for (const { id, uuid } of rows) this.subjects.set(uuid, id);
    }
    return this.subjects;
  }
}
