import type { ReaderPace, StreamKind } from './content';

const mebibyte = 1024 * 1024;
/** A reader without data for longer has a frozen picture. */
const maxGapMs = 5_000;

/** What one kind of stream did under load. Shares of the processor are of one core. */
export interface KindResult {
  kind: StreamKind;
  cpu: number;
  loopDelayMs: { p50: number; p99: number; max: number };
  memory: Record<'start' | 'end', { heldBytes: number; rssBytes: number }>;
  deliveredBytesPerSecond: number;
  /** What the readers would take if nothing held the streams up. */
  wantedBytesPerSecond: number;
  endedEarly: { reader: number; pace: ReaderPace; reason: string }[];
  /** Above about 0.9 the load was the limit, and not the pipes. */
  loadCpu: { sources: number; readers: number };
  /** Why the run failed. Empty when every stream was correct. */
  problems: string[];
}

export interface Checked {
  readers: {
    number: number;
    pace: ReaderPace;
    bytes: number;
    longestGapMs: number;
    source: number | null;
    isIntact: boolean;
  }[];
  inputs: { bytes: number; isIntact: boolean }[];
  ended: { reader: number; reason: string }[];
  heldGrowthBytes: number;
  maxGrowthBytes: number;
}

/** What is wrong with a run, whatever its speed. */
export const problemsOf = ({
  readers,
  inputs,
  ended,
  heldGrowthBytes,
  maxGrowthBytes,
}: Checked): string[] => {
  const problems: string[] = [];
  const seen = new Set<number | null>();
  for (const reader of readers) {
    const { number, pace, bytes, longestGapMs, source, isIntact } = reader;
    if (!isIntact) problems.push(`Reader ${number} got wrong data.`);
    if (pace !== 'stopped' && (bytes === 0 || longestGapMs > maxGapMs)) {
      problems.push(
        `Reader ${number} got no data for ${(longestGapMs / 1_000).toFixed(1)} s.`,
      );
    }
    if (seen.has(source))
      problems.push(`Reader ${number} got the stream of another reader.`);
    seen.add(source);
  }
  for (const [source, { bytes, isIntact }] of inputs.entries()) {
    if (!isIntact) problems.push(`Source ${source} got wrong input.`);
    if (bytes === 0) problems.push(`Source ${source} got no input.`);
  }
  for (const { reader, reason } of ended) {
    // The pipes give up on a browser that takes nothing.
    if (readers[reader]?.pace === 'stopped' && reason === 'slow_client')
      continue;
    problems.push(`The stream of reader ${reader} ended early: ${reason}.`);
  }
  if (heldGrowthBytes > maxGrowthBytes) {
    problems.push(
      `The memory in use grew by ${inMib(heldGrowthBytes)} MiB, more than the limit of ${inMib(maxGrowthBytes)} MiB.`,
    );
  }
  return problems;
};

export const notMeasured = [
  'TLS and nginx in front of the orchestrator',
  'tickets, session checks, metrics and the database',
  "the stream relay, the machines and the agent's process, which belong to the load",
  'real pictures, real browsers and real networks',
];

const inMib = (bytes: number) => (bytes / mebibyte).toFixed(1);
const percent = (share: number) => `${(share * 100).toFixed(1)} %`;

const reasonsOf = (ended: KindResult['endedEarly']) => {
  const counts = new Map<string, number>();
  for (const { pace, reason } of ended) {
    const what = `${pace} ${reason}`;
    counts.set(what, (counts.get(what) ?? 0) + 1);
  }
  return [...counts].map(([what, count]) => `${count} ${what}`).join(', ');
};

const rowOf = (result: KindResult): Record<string, string> => {
  const { loopDelayMs, memory, loadCpu } = result;
  const growth = (of: 'heldBytes' | 'rssBytes') =>
    `${inMib(memory.start[of])} > ${inMib(memory.end[of])}`;
  return {
    kind: result.kind,
    'CPU of a core': percent(result.cpu),
    'loop p50/p99/max ms': [loopDelayMs.p50, loopDelayMs.p99, loopDelayMs.max]
      .map((ms) => ms.toFixed(1))
      .join(' / '),
    'in use MiB': growth('heldBytes'),
    'RSS MiB': growth('rssBytes'),
    'MB/s delivered': `${(result.deliveredBytesPerSecond / 1e6).toFixed(1)} of ${(result.wantedBytesPerSecond / 1e6).toFixed(1)}`,
    'ended early': reasonsOf(result.endedEarly) || 'none',
    'load CPU': `${percent(loadCpu.sources)} + ${percent(loadCpu.readers)}`,
    result: result.problems.length === 0 ? 'ok' : 'FAILED',
  };
};

export const tableOf = (results: readonly KindResult[]): string => {
  const rows = results.map(rowOf);
  const columns = Object.keys(rows[0] ?? {});
  const lines = [columns, ...rows.map((row) => columns.map((at) => row[at]))];
  const widths = columns.map((_, at) =>
    Math.max(...lines.map((line) => line[at].length)),
  );
  return lines
    .map((line) =>
      line
        .map((cell, at) => cell.padEnd(widths[at]))
        .join('  ')
        .trimEnd(),
    )
    .join('\n');
};
