import {
  ConnectDomainEventAgentLifecycleState,
  DomainEventDefinedDetailType,
  DomainEventType,
  DomainEventUndefinedDetailType,
  NetworkEventLifecycleType,
  StoragePoolEventLifecycleType,
} from '@rebroid/libvirt-rpc';
import type { InventoryChange } from '../contracts/libvirt-inventory-events.port';

type ObjectChange = Extract<InventoryChange, { uuid: string }>['change'];

/** What an event means for the inventory, or `null` for an event the inventory skips. */
export type MappedChange = ObjectChange | null;

/**
 * Domain lifecycle event to change. Libvirt's event type decides, and the
 * detail refines where the same type means different things:
 *
 * | event | detail | change |
 * | --- | --- | --- |
 * | DEFINED | added, renamed, unknown | defined |
 * | DEFINED | updated, from snapshot | config |
 * | UNDEFINED | removed, migrated, unknown | undefined |
 * | UNDEFINED | renamed | config (the machine keeps its UUID and lives on) |
 * | STARTED | any | started |
 * | SUSPENDED | any | paused |
 * | RESUMED | any | resumed |
 * | STOPPED | any | stopped |
 * | SHUTDOWN, PMSUSPENDED, CRASHED | any | config (state changes the inventory shows, but not a transition it has a name for) |
 * | anything else | | skipped |
 */
export const domainLifecycleChange = (
  event: number,
  detail: number,
): MappedChange => {
  switch (event) {
    case DomainEventType.DEFINED:
      return detail === DomainEventDefinedDetailType.UPDATED ||
        detail === DomainEventDefinedDetailType.FROM_SNAPSHOT
        ? 'config'
        : 'defined';
    case DomainEventType.UNDEFINED:
      return detail === DomainEventUndefinedDetailType.RENAMED
        ? 'config'
        : 'undefined';
    case DomainEventType.STARTED:
      return 'started';
    case DomainEventType.SUSPENDED:
      return 'paused';
    case DomainEventType.RESUMED:
      return 'resumed';
    case DomainEventType.STOPPED:
      return 'stopped';
    case DomainEventType.SHUTDOWN:
    case DomainEventType.PMSUSPENDED:
    case DomainEventType.CRASHED:
      return 'config';
    default:
      return null;
  }
};

/**
 * Guest agent lifecycle: the agent connecting or disconnecting is not a power
 * transition, so it is `config` (re-read the machine). A state this client does
 * not know is skipped.
 */
export const agentLifecycleChange = (state: number): MappedChange =>
  state === ConnectDomainEventAgentLifecycleState.CONNECTED ||
  state === ConnectDomainEventAgentLifecycleState.DISCONNECTED
    ? 'config'
    : null;

/**
 * Network lifecycle: defined, undefined, started and stopped map to the
 * same-named change. A type this client does not know is skipped.
 */
export const networkLifecycleChange = (event: number): MappedChange => {
  switch (event) {
    case NetworkEventLifecycleType.DEFINED:
      return 'defined';
    case NetworkEventLifecycleType.UNDEFINED:
      return 'undefined';
    case NetworkEventLifecycleType.STARTED:
      return 'started';
    case NetworkEventLifecycleType.STOPPED:
      return 'stopped';
    default:
      return null;
  }
};

/**
 * Storage pool lifecycle: defined, undefined, started and stopped map to the
 * same-named change. Created and deleted describe the pool's backing storage
 * being built or removed, not the pool itself, so they are `config`. A type
 * this client does not know is skipped. A refresh event is always `config`.
 */
export const storagePoolLifecycleChange = (event: number): MappedChange => {
  switch (event) {
    case StoragePoolEventLifecycleType.DEFINED:
      return 'defined';
    case StoragePoolEventLifecycleType.UNDEFINED:
      return 'undefined';
    case StoragePoolEventLifecycleType.STARTED:
      return 'started';
    case StoragePoolEventLifecycleType.STOPPED:
      return 'stopped';
    case StoragePoolEventLifecycleType.CREATED:
    case StoragePoolEventLifecycleType.DELETED:
      return 'config';
    default:
      return null;
  }
};

/** A libvirt UUID (16 bytes) as the canonical lowercase text. */
export const formatUuid = (bytes: Uint8Array): string => {
  const hex = Buffer.from(bytes).toString('hex');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-');
};
