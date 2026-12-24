import { mkdtemp, rm } from 'node:fs/promises';
import { cpus, tmpdir, totalmem } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import {
  type ReaderPace,
  slowShare,
  type StreamKind,
  streamKinds,
} from './content';
import type { Pipes } from './pipes';
import type { Readers } from './readers';
import { type KindResult, notMeasured, problemsOf, tableOf } from './report';
import { Role } from './role';
import type { Sources } from './sources';

const mebibyte = 1024 * 1024;
/** Before the measurement, for the compiler and for queues to fill. */
const warmUpMs = 3_000;

const usage = `Usage: pnpm benchmark:streams [options]
  --kind <list>        ${streamKinds.join(', ')}; separated by commas (all)
  --streams <n>        streams at once, of one kind at a time (64)
  --mbit <n>           bitrate of each stream in Mbit/s (8)
  --seconds <n>        how long each kind is measured (6)
  --slow <share>       share of readers that take a quarter of the bitrate (0)
  --stopped <share>    share of readers that stop reading (0)
  --max-growth <MiB>   growth of the memory in use that fails the run
                       (1 for each stream, at least 32)`;

const readOptions = () => {
  const { values } = parseArgs({
    options: {
      kind: { type: 'string', default: streamKinds.join(',') },
      streams: { type: 'string', default: '64' },
      mbit: { type: 'string', default: '8' },
      seconds: { type: 'string', default: '6' },
      slow: { type: 'string', default: '0' },
      stopped: { type: 'string', default: '0' },
      'max-growth': { type: 'string' },
      help: { type: 'boolean' },
    },
  });
  if (values.help) return null;
  const numberOf = (
    name: Exclude<keyof typeof values, 'kind' | 'help'>,
    min: number,
    max: number,
  ) => {
    const value = Number(values[name]);
    if (value >= min && value <= max) return value;
    throw new Error(`--${name} takes a number from ${min} to ${max}.`);
  };
  const kinds = values.kind.split(',').map((name) => {
    const kind = streamKinds.find((known) => known === name);
    if (!kind) throw new Error(`There is no kind of stream named "${name}".`);
    return kind;
  });
  const streams = Math.round(numberOf('streams', 1, 1_000));
  const slow = numberOf('slow', 0, 1);
  const stopped = numberOf('stopped', 0, 1 - slow);
  return {
    kinds,
    streams,
    mbitPerStream: numberOf('mbit', 1, 1_000),
    seconds: numberOf('seconds', 1, 86_400),
    slow,
    stopped,
    maxGrowthMib:
      values['max-growth'] === undefined
        ? Math.max(32, streams)
        : numberOf('max-growth', 0, 100_000),
  };
};

type Options = NonNullable<ReturnType<typeof readOptions>>;

const pacesOf = ({ streams, slow, stopped }: Options): ReaderPace[] => {
  const slowCount = Math.round(streams * slow);
  const stoppedCount = Math.round(streams * stopped);
  return Array.from({ length: streams }, (_, number) => {
    if (number < slowCount) return 'slow';
    return number < slowCount + stoppedCount ? 'stopped' : 'fast';
  });
};

const paceShares: Readonly<Record<ReaderPace, number>> = {
  fast: 1,
  slow: slowShare,
  stopped: 0,
};

const measure = async (
  kind: StreamKind,
  options: Options,
): Promise<KindResult> => {
  const { streams, seconds } = options;
  const bytesPerSecond = (options.mbitPerStream * 1e6) / 8;
  const paces = pacesOf(options);
  const directory = await mkdtemp(join(tmpdir(), 'rebroid-load-'));
  const pipes = new Role<Pipes>(join(__dirname, 'pipes'));
  const sources = new Role<Sources>(join(__dirname, 'sources'));
  const readers = new Role<Readers>(join(__dirname, 'readers'));
  try {
    const agents =
      kind === 'agent' ? await pipes.ask('openAgentLink', streams) : [];
    const listening = await sources.ask('start', {
      kind,
      directory,
      bytesPerSecond,
      agents,
    });
    const port = await pipes.ask('start', { kind, sources: listening });
    await readers.ask('start', { port, kind, bytesPerSecond, paces });
    await delay(warmUpMs);

    // The collection that this asks for is over when the readers start to count.
    await pipes.ask('begin', undefined);
    await Promise.all([
      sources.ask('begin', undefined),
      readers.ask('begin', undefined),
    ]);
    const startedAt = performance.now();
    await delay(seconds * 1_000);
    const read = await readers.ask('finish', undefined);
    const measuredSeconds = (performance.now() - startedAt) / 1_000;
    const [{ ended, ...figures }, sent] = await Promise.all([
      pipes.ask('finish', undefined),
      sources.ask('finish', undefined),
    ]);

    const { start, end } = figures.memory;
    const delivered = read.readers.reduce((sum, { bytes }) => sum + bytes, 0);
    return {
      kind,
      ...figures,
      deliveredBytesPerSecond: delivered / measuredSeconds,
      wantedBytesPerSecond: paces.reduce(
        (sum, pace) => sum + paceShares[pace] * bytesPerSecond,
        0,
      ),
      endedEarly: ended.map(({ reader, reason }) => ({
        reader,
        pace: paces[reader],
        reason,
      })),
      loadCpu: { sources: sent.cpu, readers: read.cpu },
      problems: problemsOf({
        ...read,
        ...sent,
        ended,
        heldGrowthBytes: end.heldBytes - start.heldBytes,
        maxGrowthBytes: options.maxGrowthMib * mebibyte,
      }),
    };
  } finally {
    for (const role of [readers, pipes, sources]) role.stop();
    await rm(directory, { recursive: true, force: true });
  }
};

const run = async (options: Options) => {
  const [processor] = cpus();
  const machine = {
    processor: processor.model,
    cores: cpus().length,
    memoryGib: Math.round(totalmem() / 1024 ** 3),
    system: `${process.platform} ${process.arch}`,
    node: process.version,
  };
  console.log(
    `${options.streams} streams of ${options.mbitPerStream} Mbit/s for ${options.seconds} s, ${options.slow * 100} % slow and ${options.stopped * 100} % stopped readers, on ${machine.processor} with Node.js ${machine.node}`,
  );
  const results: KindResult[] = [];
  for (const kind of options.kinds) results.push(await measure(kind, options));

  console.log(`\n${tableOf(results)}\n`);
  console.log(
    'agent: VNC consoles through a host agent. The loop delay includes the timer of 1 ms that measures it.',
  );
  console.log(`Not measured: ${notMeasured.join('; ')}.\n`);
  for (const { kind, problems } of results) {
    for (const problem of problems) console.log(`${kind}: ${problem}`);
  }
  const passed = results.every(({ problems }) => problems.length === 0);
  console.log(
    JSON.stringify({ machine, options, results, notMeasured, passed }, null, 2),
  );
  if (!passed) process.exitCode = 1;
};

const start = async () => {
  let options: Options | null;
  try {
    options = readOptions();
  } catch (error) {
    console.error(
      `${error instanceof Error ? error.message : error}\n${usage}`,
    );
    process.exitCode = 2;
    return;
  }
  if (options) await run(options);
  else console.log(usage);
};

start().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
