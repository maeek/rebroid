import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { isMissingFileError } from '../../common/errno';
import { writePrivateFile } from '../../common/write-private-file';
import type { RestoreResult } from './restore-files';
import { pathExists } from './restore-state-files';

const RESTORE_JOURNAL_FILE = 'restore-journal.json';

const ownerSchema = z.object({ uid: z.number(), gid: z.number() }).nullable();

/**
 * One change a restore makes, written before the change. Rolling back
 * undoes each step newest first and tolerates a step whose change never
 * happened or was already undone.
 */
const stepSchema = z.intersection(
  z.discriminatedUnion('kind', [
    z.object({
      kind: z.literal('moved'),
      from: z.string(),
      to: z.string(),
      owner: ownerSchema,
    }),
    z.object({
      kind: z.literal('placed'),
      path: z.string(),
      companions: z.array(z.string()),
    }),
    z.object({ kind: z.literal('volume_created'), volume: z.string() }),
    z.object({
      kind: z.literal('volume_copy'),
      volume: z.string(),
      copy: z.string(),
      copied: z.boolean(),
    }),
    z.object({ kind: z.literal('upload'), path: z.string() }),
    // What v1.0.0 and earlier record for an uploaded APK.
    z.object({ kind: z.literal('apk'), path: z.string() }),
  ]),
  z.object({ undone: z.boolean().optional() }),
);

const journalSchema = z.object({
  restore: z.object({
    id: z.string(),
    entryPoint: z.enum(['console', 'setup', 'cli']),
    requestedBy: z.object({ userId: z.string(), label: z.string() }).nullable(),
    startedAt: z.string(),
    backup: z.object({
      fileName: z.string(),
      createdAt: z.string(),
      rebroidVersion: z.string(),
    }),
  }),
  keepCurrentDeviceData: z.boolean(),
  stagingDir: z.string(),
  preRestoreDir: z.string(),
  steps: z.array(stepSchema),
  /** Set once the restore settled, just before its result is written. */
  outcome: z.custom<RestoreResult>().nullable(),
});

export type RestoreJournalStep = z.infer<typeof stepSchema>;
export type RestoreJournal = z.infer<typeof journalSchema>;

/** Thrown when a journal exists but cannot be read back. */
class UnreadableRestoreJournalError extends Error {}

const journalPath = (backupsDir: string) =>
  join(backupsDir, RESTORE_JOURNAL_FILE);

/** The journal of a restore that did not finish, or null when there is none. */
export async function readRestoreJournal(
  backupsDir: string,
): Promise<RestoreJournal | null> {
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(journalPath(backupsDir), 'utf8'));
  } catch (error) {
    if (isMissingFileError(error)) return null;
    throw new UnreadableRestoreJournalError(
      'The journal of the interrupted restore is unreadable.',
    );
  }
  const parsed = journalSchema.safeParse(raw);
  if (!parsed.success)
    throw new UnreadableRestoreJournalError(
      'The journal of the interrupted restore is unreadable.',
    );
  return parsed.data;
}

export const restoreJournalExists = (backupsDir: string) =>
  pathExists(journalPath(backupsDir));

const writeRestoreJournal = (backupsDir: string, journal: RestoreJournal) =>
  writePrivateFile(journalPath(backupsDir), JSON.stringify(journal));

export const removeRestoreJournal = (backupsDir: string) =>
  rm(journalPath(backupsDir), { force: true });

/** Keeps the journal of a running restore on disk, so a restore that dies half-way can be rolled back on the next start. */
export class RestoreJournalWriter {
  constructor(
    private readonly backupsDir: string,
    readonly journal: RestoreJournal,
  ) {}

  save() {
    return writeRestoreJournal(this.backupsDir, this.journal);
  }

  /** Records a step before it is taken. Save again after changing the step. */
  async record(step: RestoreJournalStep) {
    this.journal.steps.push(step);
    await this.save();
  }

  get steps() {
    return this.journal.steps;
  }
}
