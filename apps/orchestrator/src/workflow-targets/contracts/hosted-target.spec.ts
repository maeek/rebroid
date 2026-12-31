import { describe, it, expect, vi } from 'vitest';
import type { PrepareTarget } from './workflow-targets.port';
import { type HostedTarget, holdHostedTarget } from './hosted-target';

const adapters = {};

const setup = () => {
  const calls: string[] = [];
  const note = (call: string) => () => {
    calls.push(call);
  };
  const authorize = vi.fn(async ({ command }: { command?: string }) => {
    calls.push(command ? `authorize ${command}` : 'authorize');
    return { canUseInternet: true, maxOpenApps: 3 };
  });
  const run = new AbortController();
  const assertHeld = vi.fn(note('held'));
  const request = {
    authorization: {
      authorize,
      assertWebhookGrant: async () => note('webhook')(),
      revocable: false,
    },
    signal: run.signal,
    onPhase: async () => note('phase')(),
  } as unknown as PrepareTarget;
  const target: HostedTarget = {
    phase: { phase: 'checking', message: 'Checking.' },
    assertHeld,
    open: () => {
      calls.push('open');
      return adapters;
    },
    conditionValues: () => ({}),
  };
  return { calls, run, authorize, assertHeld, request, target };
};

describe('holding a hosted machine for a run', () => {
  it('asks the machine for nothing before the run is authorized', async () => {
    const { calls, request, target } = setup();
    const held = await holdHostedTarget(request, target);
    expect(calls).toEqual([
      'held',
      'phase',
      'authorize',
      'webhook',
      'held',
      'open',
    ]);
    expect(held.grant).toEqual({ canUseInternet: true });
    expect(held.binding).toEqual({
      targetProfileMode: null,
      targetProfileName: null,
    });
  });
});
