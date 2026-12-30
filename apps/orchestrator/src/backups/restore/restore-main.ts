// The offline restore, run by `rebroid-app restore` with web and the
// orchestrator stopped:
//   restore --file <path or name in BACKUPS_DIR> [--passphrase-file <file>] [--discard-current-device-data] [--force]
//   restore --pending
// Both first roll back a restore that was interrupted half-way and stop
// there; run the restore again afterwards.
// --file refuses while Rebroid or device runtimes run,
// unless --force is passed. --pending runs from the supervisor before any
// role starts, after the restart stopped every device.
// A passphrase-protected backup takes its passphrase from the file, or from
// standard input; a backup without a passphrase asks for none. Progress goes
// to stderr and the result as JSON to stdout. Exits 0 when the restore
// succeeded or none was pending, 1 when it failed or rolled back, 2 when it
// was refused or misused (nothing changed).
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { readFile } from 'node:fs/promises';
import { isAbsolute, join, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { getErrorMessage } from '../../common/error-message';
import {
  DOCKER_VOLUME_ARCHIVE,
  type DockerVolumeArchivePort,
} from '../../docker/contracts/docker-volume-archive.port';
import { BackupArchiveReader } from '../archive/backup-archive-reader';
import { needsPassphrase } from '../archive/manifest';
import { RestoreCliModule } from './restore-cli.module';
import { failedRestoreResult, RestoreCoordinator } from './restore-coordinator';
import {
  readRestoreMarker,
  removeRestoreMarker,
  writeRestoreResult,
  type RestoreResult,
} from './restore-files';
import { restoreJournalExists } from './restore-journal';
import { restoreLayoutFromConfig, type RestoreLayout } from './restore-layout';
import {
  orchestratorAnswers,
  refuseRunningStack,
  StackRunningError,
} from './restore-running-stack';
import { RestoreRefusedError } from './restore-stager.port';
import { RestoreStager } from './restore-stager';

const usage = `Usage: rebroid-app restore --file <backup> [--passphrase-file <file>] [--discard-current-device-data] [--force]
       rebroid-app restore --pending`;

class UsageError extends Error {}

const log = (message: string) =>
  process.stderr.write(`rebroid restore: ${message}\n`);

function parse(argv: string[]) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      strict: true,
      options: {
        file: { type: 'string' },
        'passphrase-file': { type: 'string' },
        'discard-current-device-data': { type: 'boolean', default: false },
        force: { type: 'boolean', default: false },
        pending: { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false },
      },
    }).values;
  } catch (error) {
    throw new UsageError(getErrorMessage(error));
  }
  if (parsed.help) return { mode: 'help' as const };
  if (parsed.pending === Boolean(parsed.file))
    throw new UsageError('Pass either --file or --pending.');
  if (parsed.pending) {
    if (
      parsed['passphrase-file'] ||
      parsed['discard-current-device-data'] ||
      parsed.force
    )
      throw new UsageError('--pending takes no other options.');
    return { mode: 'pending' as const };
  }
  return {
    mode: 'file' as const,
    file: parsed.file!,
    passphraseFile: parsed['passphrase-file'],
    keepCurrentDeviceData: !parsed['discard-current-device-data'],
    force: Boolean(parsed.force),
  };
}

/** One trailing line break is not part of a passphrase. */
const withoutLineBreak = (value: string) => value.replace(/\r?\n$/, '');

async function readPassphrase(file: string | undefined) {
  if (file) return withoutLineBreak(await readFile(file, 'utf8'));
  if (process.stdin.isTTY) return readHiddenLine('Backup passphrase: ');
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return withoutLineBreak(Buffer.concat(chunks).toString('utf8'));
}

/**
 * Whether the backup needs a passphrase. An unreadable backup asks for
 * none; staging refuses it with the real reason.
 */
async function backupNeedsPassphrase(path: string) {
  let reader: BackupArchiveReader;
  try {
    reader = await BackupArchiveReader.open(path);
  } catch {
    return false;
  }
  try {
    return needsPassphrase(await reader.describe());
  } catch {
    return false;
  } finally {
    reader.close();
  }
}

function readHiddenLine(prompt: string) {
  return new Promise<string>((resolvePassphrase) => {
    const { stdin } = process;
    let value = '';
    process.stderr.write(prompt);
    stdin.setRawMode(true);
    stdin.setEncoding('utf8');
    const onData = (input: string) => {
      for (const character of input) {
        if (character === '\r' || character === '\n') {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off('data', onData);
          process.stderr.write('\n');
          resolvePassphrase(value);
          return;
        }
        if (character === '\u0003') {
          stdin.setRawMode(false);
          process.stderr.write('\n');
          process.exit(130);
        }
        value =
          character === '\u007f' || character === '\b'
            ? [...value].slice(0, -1).join('')
            : value + character;
      }
    };
    stdin.on('data', onData);
    stdin.resume();
  });
}

/** A name without a directory refers to the backups directory. */
const backupPath = (file: string, backupsDir: string) =>
  isAbsolute(file) || file.includes(sep) || file.includes('/')
    ? resolve(file)
    : join(backupsDir, file);

const exitCodeFor = (result: RestoreResult) =>
  result.status === 'succeeded' ? 0 : 1;

async function withCoordinator<T>(
  operation: (
    coordinator: RestoreCoordinator,
    layout: RestoreLayout,
    volumes: DockerVolumeArchivePort,
  ) => Promise<T>,
) {
  const app = await NestFactory.createApplicationContext(RestoreCliModule, {
    logger: ['error', 'warn'],
  });
  try {
    const layout = restoreLayoutFromConfig(app.get(ConfigService));
    const volumes = app.get<DockerVolumeArchivePort>(DOCKER_VOLUME_ARCHIVE);
    const coordinator = new RestoreCoordinator({
      volumes,
      stager: app.get(RestoreStager),
      layout,
      log,
    });
    return await operation(coordinator, layout, volumes);
  } finally {
    await app.close();
  }
}

/** Records why a scheduled restore could not run at all, so it is not retried on every start. */
async function abandonPending(backupsDir: string, error: unknown) {
  const marker = await readRestoreMarker(backupsDir).catch(() => null);
  if (!marker) return;
  const now = new Date();
  await writeRestoreResult(
    backupsDir,
    failedRestoreResult(
      {
        entryPoint: marker.entryPoint,
        requestedBy: marker.requestedBy,
        fileName: marker.fileName,
        manifest: null,
      },
      `The restore could not start: ${getErrorMessage(error)} Nothing was changed.`,
      now,
      now,
    ),
  );
  await removeRestoreMarker(backupsDir);
}

async function run(argv: string[]): Promise<number> {
  const command = parse(argv);
  if (command.mode === 'help') {
    process.stdout.write(`${usage}\n`);
    return 0;
  }
  const controller = new AbortController();
  for (const signal of ['SIGINT', 'SIGTERM'] as const)
    process.once(signal, () => {
      log(`${signal} received; stopping the restore.`);
      controller.abort(new Error(`The restore was interrupted by ${signal}.`));
    });

  if (command.mode === 'pending') {
    const backupsDir = resolve(
      process.env.BACKUPS_DIR?.trim() || './data/backups',
    );
    if (
      !(await readRestoreMarker(backupsDir).catch(() => true)) &&
      !(await restoreJournalExists(backupsDir))
    ) {
      log('No restore is pending.');
      return 0;
    }
    try {
      const result = await withCoordinator((coordinator) =>
        coordinator.applyPending(controller.signal),
      );
      if (!result) return 0;
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
      return exitCodeFor(result);
    } catch (error) {
      log(`The pending restore could not run: ${getErrorMessage(error)}`);
      await abandonPending(backupsDir, error).catch((abandonError: unknown) =>
        log(`Could not record the failure: ${getErrorMessage(abandonError)}`),
      );
      return 1;
    }
  }

  const result = await withCoordinator(
    async (coordinator, { backupsDir, orchestrator }, volumes) => {
      if (command.force)
        log('--force: not checking whether Rebroid is running.');
      else
        await refuseRunningStack({
          runningDeviceRuntimes: () => volumes.runningDeviceRuntimes(),
          containersOnDatabases: () =>
            volumes.runningContainersSharing(orchestrator.databasePath),
          orchestratorAnswers: () =>
            orchestratorAnswers(
              `http://127.0.0.1:${process.env.PORT?.trim() || '4100'}/health/live`,
            ),
        });
      const archivePath = backupPath(command.file, backupsDir);
      const passphrase =
        command.passphraseFile || (await backupNeedsPassphrase(archivePath))
          ? await readPassphrase(command.passphraseFile)
          : undefined;
      return coordinator.restoreFile({
        archivePath,
        passphrase,
        keepCurrentDeviceData: command.keepCurrentDeviceData,
        signal: controller.signal,
        onPhase: (phase) => log(`${phase.replaceAll('_', ' ')}…`),
      });
    },
  );
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  return exitCodeFor(result);
}

run(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (error: unknown) => {
    if (error instanceof UsageError) {
      log(`${error.message}\n${usage}`);
      process.exit(2);
    }
    if (error instanceof StackRunningError) {
      log(`Refused: ${error.message} Nothing was changed.`);
      process.exit(2);
    }
    if (error instanceof RestoreRefusedError) {
      log(`Refused: ${error.message} Nothing was changed.`);
      process.exit(2);
    }
    log(`Failed: ${getErrorMessage(error)}`);
    process.exit(1);
  },
);
