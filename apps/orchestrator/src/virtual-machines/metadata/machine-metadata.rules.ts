import { BadRequestException } from '@nestjs/common';
import type { MachineMetadata } from '../persistence/machine-metadata.entity';

/** What a user may put on a machine. The DTO documents the same bounds. */
export const machineMetadataLimits = {
  maxTags: 20,
  maxTagLength: 32,
  maxNoteLength: 2_000,
  maxUserIdLength: 200,
} as const;

/** Rebroid's own view of a machine: who owns it, how it is labelled. */
export interface MachineAnnotation {
  ownerUserId: string | null;
  tags: string[];
  note: string;
}

const controlCharacters = /\p{Cc}/u;

/** Trims, drops repeats and checks the bounds. Throws a 400 for anything outside them. */
export const normalizeTags = (tags: readonly unknown[]): string[] => {
  const { maxTags, maxTagLength } = machineMetadataLimits;
  const normalized: string[] = [];
  for (const tag of tags) {
    if (typeof tag !== 'string') {
      throw new BadRequestException('Tags must be strings.');
    }
    const trimmed = tag.trim();
    if (
      trimmed.length === 0 ||
      trimmed.length > maxTagLength ||
      controlCharacters.test(trimmed)
    ) {
      throw new BadRequestException(
        `A tag must be 1 to ${maxTagLength} characters without control characters.`,
      );
    }
    if (!normalized.includes(trimmed)) normalized.push(trimmed);
  }
  if (normalized.length > maxTags) {
    throw new BadRequestException(
      `A machine can have at most ${maxTags} tags.`,
    );
  }
  return normalized;
};

export const normalizeNote = (note: unknown): string => {
  if (typeof note !== 'string') {
    throw new BadRequestException('The note must be a string.');
  }
  const trimmed = note.trim();
  if (trimmed.length > machineMetadataLimits.maxNoteLength) {
    throw new BadRequestException(
      `The note can have at most ${machineMetadataLimits.maxNoteLength} characters.`,
    );
  }
  return trimmed;
};

/** A row that says nothing is not kept. */
export const isBlank = (
  record: Pick<MachineMetadata, 'ownerUserId' | 'tags' | 'note'>,
): boolean =>
  record.ownerUserId === null && record.tags.length === 0 && !record.note;

export const annotationOf = (
  record: Pick<MachineMetadata, 'ownerUserId' | 'tags' | 'note'> | undefined,
): MachineAnnotation => ({
  ownerUserId: record?.ownerUserId ?? null,
  tags: record?.tags ?? [],
  note: record?.note ?? '',
});

/** A live snapshot showed the machine: the orphan clock starts over. */
export const seen = (record: MachineMetadata, now: Date): MachineMetadata => ({
  ...record,
  lastSeenAt: now,
  unseenMs: 0,
  checkedAt: now,
});

/**
 * A live snapshot did not show the machine. The clock counts from the later
 * of the last count and the moment the host's snapshot became live, so time
 * the host was unreachable, removed or not yet read is never counted.
 * Returns the record unchanged when no time has passed.
 */
export const unseen = (
  record: MachineMetadata,
  liveSince: Date,
  now: Date,
): MachineMetadata => {
  const from = Math.max(record.checkedAt.getTime(), liveSince.getTime());
  const elapsed = Math.max(0, now.getTime() - from);
  if (elapsed === 0) return record;
  return { ...record, unseenMs: record.unseenMs + elapsed, checkedAt: now };
};

export const newRecord = (
  hostId: string,
  uuid: string,
  now: Date,
): MachineMetadata => ({
  hostId,
  uuid,
  ownerUserId: null,
  tags: [],
  note: '',
  createdAt: now,
  updatedAt: now,
  lastSeenAt: now,
  unseenMs: 0,
  checkedAt: now,
});
