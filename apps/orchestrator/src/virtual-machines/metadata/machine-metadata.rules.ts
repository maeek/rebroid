import { BadRequestException } from '@nestjs/common';
import {
  defaultKeyboardLayoutId,
  isKeyboardLayoutId,
  keyboardLayoutIds,
  type KeyboardLayoutId,
} from '@rebroid/rfb/keyboard';
import {
  isMachineColorKey,
  type MachineColorKey,
  machineColorOf,
} from '@rebroid/core/machines/colors';
import {
  isMachineIconKey,
  type MachineIconKey,
} from '@rebroid/core/machines/icons';
import { machineMetadataLimits } from '@rebroid/core/virtual-machines/limits';
import { isGuestAddress } from '@rebroid/libvirt-adapter/contracts';
import type {
  MachineMetadata,
  StoredConnection,
} from '../persistence/machine-metadata.entity';

/** Rebroid's own view of a machine: who owns it, how it is labelled. */
export interface MachineAnnotation {
  ownerUserId: string | null;
  tags: string[];
  note: string;
  /** What the machine is called in Rebroid; null means its libvirt name. */
  displayName: string | null;
  /** A key of the icon set; null means the generic desktop icon. */
  icon: MachineIconKey | null;
  /** A key of the machine colours; null means the colour of the first letter of its name. */
  color: MachineColorKey | null;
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

/** Trims the name. Null clears it. A 400 for anything empty, too long or with control characters. */
export const normalizeDisplayName = (name: unknown): string | null => {
  if (name === null) return null;
  const { maxDisplayNameLength } = machineMetadataLimits;
  const trimmed = typeof name === 'string' ? name.trim() : '';
  if (
    trimmed.length === 0 ||
    trimmed.length > maxDisplayNameLength ||
    controlCharacters.test(trimmed)
  ) {
    throw new BadRequestException(
      `The display name must be 1 to ${maxDisplayNameLength} characters without control characters, or null.`,
    );
  }
  return trimmed;
};

/** A key of the icon set, or null to clear it. A 400 for any other value. */
export const parseIcon = (icon: unknown): MachineIconKey | null => {
  if (icon === null) return null;
  if (!isMachineIconKey(icon)) {
    throw new BadRequestException(
      'The icon must be a key of the machine icon set, or null.',
    );
  }
  return icon;
};

/** A key of the machine colours, or null for automatic. A 400 for any other value. */
export const parseColor = (color: unknown): MachineColorKey | null => {
  if (color === null) return null;
  if (!isMachineColorKey(color)) {
    throw new BadRequestException(
      'The color must be a key of the machine colors, or null.',
    );
  }
  return color;
};

/** Throws a 400 for a layout the keyboard tables do not have. */
export const parseKeyboardLayout = (layout: unknown): KeyboardLayoutId => {
  if (!isKeyboardLayoutId(layout)) {
    throw new BadRequestException(
      `The keyboard layout must be one of ${keyboardLayoutIds.join(', ')}.`,
    );
  }
  return layout;
};

/**
 * The layout a stored value means. Null is the default, and so is a value
 * the tables no longer have, so a layout dropped in a later release does not
 * break a machine's console.
 */
export const effectiveKeyboardLayout = (
  stored: string | null | undefined,
): KeyboardLayoutId =>
  isKeyboardLayoutId(stored) ? stored : defaultKeyboardLayoutId;

/** The value to store for a layout: the default is stored as null. */
export const storedKeyboardLayout = (
  layout: KeyboardLayoutId,
): KeyboardLayoutId | null =>
  layout === defaultKeyboardLayoutId ? null : layout;

/** What Rebroid stored about Remote Desktop of the machine's guest. */
export interface MachineRdpSettings {
  /** The SHA-256 fingerprint of the trusted certificate. */
  certificate: string | null;
  address: string | null;
}

/** A literal address that can be a guest's, or null to clear it. A 400 for any other value. */
export const parseRdpAddress = (address: string | null): string | null => {
  if (address !== null && !isGuestAddress(address)) {
    throw new BadRequestException(
      'The address must be an IP address of the guest, or null.',
    );
  }
  return address;
};

/** Which linked remote desktop, and the computer it leads to. Another protocol, address or port is another computer. */
export type ConnectionTarget = Pick<
  StoredConnection,
  'id' | 'protocol' | 'host' | 'port'
>;

export const isSameTarget = (
  one: ConnectionTarget,
  other: ConnectionTarget,
): boolean =>
  one.id === other.id &&
  one.protocol === other.protocol &&
  one.host === other.host &&
  one.port === other.port;

/** A row that says nothing is not kept. */
export const isBlank = (
  record: Pick<
    MachineMetadata,
    | 'ownerUserId'
    | 'tags'
    | 'note'
    | 'keyboardLayout'
    | 'displayName'
    | 'icon'
    | 'color'
    | 'templateId'
    | 'rdpCertificate'
    | 'rdpAddress'
    | 'connections'
  >,
): boolean =>
  record.ownerUserId === null &&
  record.templateId === null &&
  record.displayName === null &&
  record.icon === null &&
  record.color === null &&
  record.rdpCertificate === null &&
  record.rdpAddress === null &&
  !record.connections?.length &&
  record.tags.length === 0 &&
  !record.note &&
  record.keyboardLayout === null;

export const annotationOf = (
  record:
    | Pick<
        MachineMetadata,
        'ownerUserId' | 'tags' | 'note' | 'displayName' | 'icon' | 'color'
      >
    | undefined,
): MachineAnnotation => ({
  ownerUserId: record?.ownerUserId ?? null,
  tags: record?.tags ?? [],
  note: record?.note ?? '',
  displayName: record?.displayName ?? null,
  // A key dropped in a later release shows the generic icon.
  icon: isMachineIconKey(record?.icon) ? record.icon : null,
  color: machineColorOf(record?.color),
});

/** A live snapshot showed the machine: the orphan clock starts over. */
export const seen = (record: MachineMetadata, now: Date): MachineMetadata => ({
  ...record,
  lastSeenAt: now,
  unseenMs: 0,
  checkedAt: now,
  hostRemovedAt: null,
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
  keyboardLayout: null,
  displayName: null,
  icon: null,
  color: null,
  rdpCertificate: null,
  rdpAddress: null,
  connections: null,
  createdAt: now,
  updatedAt: now,
  lastSeenAt: now,
  unseenMs: 0,
  checkedAt: now,
  hostRemovedAt: null,
  templateId: null,
});
