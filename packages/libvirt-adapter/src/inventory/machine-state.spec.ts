import { describe, it, expect } from 'vitest';
import { DomainPausedReason, DomainState } from '@rebroid/libvirt-rpc';
import { machineStateOf } from './machine-state';
import { formatUuid, parseUuid } from './uuid';

describe('machine state', () => {
  it('names the state and the reason of that state', () => {
    expect(
      machineStateOf(DomainState.PAUSED, DomainPausedReason.IOERROR),
    ).toEqual({ state: 'paused', stateReason: 'io-error' });
    expect(machineStateOf(DomainState.SHUTOFF, 2)).toEqual({
      state: 'shutoff',
      stateReason: 'destroyed',
    });
    expect(machineStateOf(DomainState.RUNNING, 1)).toEqual({
      state: 'running',
      stateReason: 'booted',
    });
  });

  it('falls back to unknown for numbers it does not know', () => {
    expect(machineStateOf(DomainState.NOSTATE, 0)).toEqual({
      state: 'unknown',
      stateReason: 'unknown',
    });
    expect(machineStateOf(DomainState.RUNNING, 999).stateReason).toBe(
      'unknown',
    );
    expect(machineStateOf(42, 1).state).toBe('unknown');
  });
});

describe('UUIDs', () => {
  it('round-trips between libvirt bytes and the canonical string', () => {
    const text = '0b2f3a4c-6d1e-4b7a-9c58-3f1d2e4a5b61';
    const bytes = parseUuid(text);
    expect(bytes).toHaveLength(16);
    expect(formatUuid(bytes as Uint8Array)).toBe(text);
  });

  it('accepts upper case and rejects anything else', () => {
    expect(parseUuid('0B2F3A4C-6D1E-4B7A-9C58-3F1D2E4A5B61')).not.toBeNull();
    expect(parseUuid('0b2f3a4c6d1e4b7a9c583f1d2e4a5b61')).toBeNull();
    expect(parseUuid('not-a-uuid')).toBeNull();
    expect(parseUuid('')).toBeNull();
  });
});
