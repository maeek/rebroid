import { describe, it, expect } from 'vitest';
import { claimChanges, claimDecisionFor } from './machine-claims.rules';

describe('machine claim rules', () => {
  it.each([
    ['running', 'claim'],
    ['blocked', 'claim'],
    ['paused', 'claim'],
    ['shutting-down', 'claim'],
    ['crashed', 'claim'],
    ['suspended', 'claim'],
    ['shutoff', 'release'],
    ['unknown', 'keep'],
  ] as const)('a machine seen %s is %s', (state, decision) => {
    expect(claimDecisionFor(state)).toBe(decision);
  });

  it('claims open machines, releases shut off and missing ones, and leaves the rest', () => {
    expect(
      claimChanges(
        new Set(['kept', 'stopped', 'gone', 'odd']),
        [
          { uuid: 'kept', state: 'running' },
          { uuid: 'stopped', state: 'shutoff' },
          { uuid: 'new', state: 'paused' },
          { uuid: 'odd', state: 'unknown' },
          { uuid: 'idle', state: 'shutoff' },
        ],
        new Set(),
      ),
    ).toEqual({ add: ['new'], remove: ['stopped', 'gone'] });
  });

  it('never releases a machine whose start is in flight', () => {
    expect(
      claimChanges(
        new Set(['starting', 'missing']),
        [{ uuid: 'starting', state: 'shutoff' }],
        new Set(['starting', 'missing']),
      ),
    ).toEqual({ add: [], remove: [] });
  });
});
