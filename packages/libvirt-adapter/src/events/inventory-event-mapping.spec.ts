import { describe, it, expect } from 'vitest';
import {
  ConnectDomainEventAgentLifecycleState,
  DomainEventDefinedDetailType,
  DomainEventType,
  DomainEventUndefinedDetailType,
} from '@rebroid/libvirt-rpc';
import {
  agentLifecycleChange,
  domainLifecycleChange,
} from './inventory-event-mapping';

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
});
