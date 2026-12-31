import type { MetricSettings } from "../contracts/metrics";
import { floorTo, type HistoryWindow } from "./history-window";

/** The SQLite database that holds the samples. */
export interface MetricDatabase {
  query<Row>(sql: string, parameters?: unknown[]): Promise<Row[]>;
}

export type Sample<Column extends string> = Record<Column, number | null>;
/** What one of each value stands for in the table: 0.1 keeps tenths. */
export type SampleUnits<Column extends string> = Readonly<
  Record<Column, number>
>;
/** What samples are kept under: a name, or a number that stands for one. */
export type SampleSubject = string | number;
export interface SampleHistory<Column extends string> {
  at: number[];
  history: Record<Column, (number | null)[]>;
}

const pruneEverySeconds = 3_600;

/**
 * The samples of one kind of thing in a table of its own, with the columns
 * `subject`, `at` and the measured ones. Every sample is kept as it was
 * measured until it is too old, and averaged only when a graph is read. Every
 * statement names one subject, so that it reads a range of the primary key.
 */
export class MetricSamples<Column extends string> {
  private readonly columnList: string;
  private readonly averages: string;
  private prunedAt = 0;

  constructor(
    private readonly database: MetricDatabase,
    private readonly table: string,
    private readonly columns: readonly Column[],
    /** For a table of whole numbers, which take a fraction of the space. Values are kept as measured without it. */
    private readonly units?: SampleUnits<Column>,
  ) {
    this.columnList = columns.join(", ");
    this.averages = columns
      .map((name) => {
        const unit = units ? ` * ${units[name]}` : "";
        return `AVG(${name})${unit} AS ${name}`;
      })
      .join(", ");
  }

  /** Stores what was measured at `at`, in seconds. */
  async add(
    at: number,
    samples: ReadonlyMap<SampleSubject, Sample<Column>>,
    { keepHistory, sampleSeconds }: MetricSettings,
  ) {
    if (!keepHistory || !samples.size) return;
    const time = floorTo(at, sampleSeconds);
    const row = `(${Array(this.columns.length + 2)
      .fill("?")
      .join(", ")})`;
    const values = [...samples].flatMap(([subject, sample]) => [
      subject,
      time,
      ...this.columns.map((name) => this.stored(name, sample[name])),
    ]);
    await this.database.query(
      `INSERT OR REPLACE INTO ${this.table} (subject, at, ${this.columnList})
       VALUES ${Array(samples.size).fill(row).join(", ")}`,
      values,
    );
  }

  /** Drops what is too old. Call after `add`: it has something to do once an hour. */
  async prune(now: number, retentionDays: number): Promise<void> {
    if (now - this.prunedAt < pruneEverySeconds) return;
    const oldest = now - retentionDays * 86_400;
    for (const subject of await this.subjects())
      await this.database.query(
        `DELETE FROM ${this.table} WHERE subject = ? AND at < ?`,
        [subject, oldest],
      );
    this.prunedAt = now;
  }

  async read(
    subject: SampleSubject,
    { from, to, bucketSeconds }: HistoryWindow,
  ): Promise<SampleHistory<Column>> {
    const rows = await this.database.query<Sample<Column> & { bucket: number }>(
      `SELECT at / ${bucketSeconds} * ${bucketSeconds} AS bucket, ${this.averages}
       FROM ${this.table}
       WHERE subject = ? AND at >= ? AND at <= ?
       GROUP BY bucket ORDER BY bucket`,
      [subject, from, to],
    );
    return {
      at: rows.map(({ bucket }) => bucket),
      history: Object.fromEntries(
        this.columns.map((name) => [name, rows.map((row) => row[name])]),
      ) as unknown as Record<Column, (number | null)[]>,
    };
  }

  private stored(name: Column, value: number | null) {
    return this.units && value !== null
      ? Math.round(value / this.units[name])
      : value;
  }

  /** Steps from one subject to the next in the key, instead of reading every sample. */
  private async subjects(): Promise<SampleSubject[]> {
    const rows = await this.database.query<{ subject: SampleSubject }>(
      `WITH RECURSIVE found(subject) AS (
         SELECT MIN(subject) FROM ${this.table}
         UNION ALL
         SELECT (SELECT MIN(subject) FROM ${this.table} WHERE subject > found.subject)
         FROM found WHERE found.subject IS NOT NULL
       ) SELECT subject FROM found WHERE subject IS NOT NULL`,
    );
    return rows.map(({ subject }) => subject);
  }
}
