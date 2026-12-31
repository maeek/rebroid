import { describe, it, expect } from 'vitest';
import {
  ConnectDomainEventAgentLifecycleState,
  DomainEventDefinedDetailType,
  DomainEventType,
  DomainEventUndefinedDetailType,
  NetworkEventLifecycleType,
  StoragePoolEventLifecycleType,
} from '@rebroid/libvirt-rpc';
import {
  agentLifecycleChange,
  domainLifecycleChange,
  networkLifecycleChange,
  storagePoolLifecycleChange,
} from './inventory-event-mapping';
import { formatUuid } from '../inventory/uuid';

describe('inventory event mapping', () => {
  it.each([
    [DomainEventType.DEFINED, DomainEventDefinedDetailType.ADDED, 'defined'],
    [DomainEventType.DEFINED, DomainEventDefinedDetailType.RENAMED, 'defined'],
    [DomainEventType.DEFINED, DomainEventDefinedDetailType.UPDATED, 'config'],
    [
      DomainEventType.DEFINED,
      DomainEventDefinedDetailType.FROM_SNAPSHOT,
      'config',
    ],
    [
      DomainEventType.UNDEFINED,
      DomainEventUndefinedDetailType.REMOVED,
      'undefined',
    ],
    [
      DomainEventType.UNDEFINED,
      DomainEventUndefinedDetailType.MIGRATED,
      'undefined',
    ],
    [
      DomainEventType.UNDEFINED,
      DomainEventUndefinedDetailType.RENAMED,
      'config',
    ],
    [DomainEventType.STARTED, 3, 'started'],
    [DomainEventType.SUSPENDED, 1, 'paused'],
    [DomainEventType.RESUMED, 0, 'resumed'],
    [DomainEventType.STOPPED, 5, 'stopped'],
    [DomainEventType.SHUTDOWN, 0, 'config'],
    [DomainEventType.PMSUSPENDED, 0, 'config'],
    [DomainEventType.CRASHED, 0, 'config'],
    [42, 0, null],
  ])('maps domain lifecycle %i/%i to %s', (event, detail, expected) => {
    expect(domainLifecycleChange(event, detail)).toBe(expected);
  });

  it('maps agent lifecycle to config and skips unknown states', () => {
    expect(
      agentLifecycleChange(ConnectDomainEventAgentLifecycleState.CONNECTED),
    ).toBe('config');
    expect(
      agentLifecycleChange(ConnectDomainEventAgentLifecycleState.DISCONNECTED),
    ).toBe('config');
    expect(agentLifecycleChange(0)).toBeNull();
  });

  it('maps network and pool lifecycle', () => {
    expect(networkLifecycleChange(NetworkEventLifecycleType.STARTED)).toBe(
      'started',
    );
    expect(networkLifecycleChange(NetworkEventLifecycleType.UNDEFINED)).toBe(
      'undefined',
    );
    expect(networkLifecycleChange(77)).toBeNull();
    expect(
      storagePoolLifecycleChange(StoragePoolEventLifecycleType.STOPPED),
    ).toBe('stopped');
    expect(
      storagePoolLifecycleChange(StoragePoolEventLifecycleType.DELETED),
    ).toBe('config');
    expect(storagePoolLifecycleChange(77)).toBeNull();
  });

  it('formats a UUID in the canonical form', () => {
    expect(
      formatUuid(
        Uint8Array.from([
          0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 255,
        ]),
      ),
    ).toBe('00010203-0405-0607-0809-0a0b0c0d0eff');
  });
});
