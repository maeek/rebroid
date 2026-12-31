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

  it('checks the machine before each operation and after the last step', async () => {
    const { calls, run, request, target } = setup();
    const held = await holdHostedTarget(request, target);
    calls.length = 0;
    await held.reauthorize?.(run.signal, 'machine.start');
    const used = await held.use(held.grant, run.signal, async (ports) => {
      calls.push('operation');
      return ports;
    });
    expect(used).toBe(adapters);
    await held.confirm?.(run.signal);
    expect(calls).toEqual([
      'authorize machine.start',
      'held',
      'operation',
      'authorize',
      'held',
    ]);
    // Also around a step that does no work on the machine.
    expect(held.holdsDuring?.('debug.log')).toBe(true);
  });

  it('does nothing on a machine that its account lost', async () => {
    const { request, target, assertHeld, run } = setup();
    const held = await holdHostedTarget(request, target);
    assertHeld.mockImplementation(() => {
      throw new Error('lost');
    });
    const operation = vi.fn();
    await expect(held.use(held.grant, run.signal, operation)).rejects.toThrow(
      'lost',
    );
    expect(operation).not.toHaveBeenCalled();
    await expect(held.confirm?.(run.signal)).rejects.toThrow('lost');
  });

  it('does not open the machine of a run that was refused or canceled', async () => {
    const refused = setup();
    refused.authorize.mockRejectedValue(new Error('refused'));
    await expect(
      holdHostedTarget(refused.request, refused.target),
    ).rejects.toThrow('refused');
    expect(refused.calls).not.toContain('open');

    const canceled = setup();
    canceled.assertHeld.mockImplementation(() =>
      canceled.run.abort(new Error('canceled')),
    );
    await expect(
      holdHostedTarget(canceled.request, canceled.target),
    ).rejects.toThrow('canceled');
    expect(canceled.calls).toEqual([]);
  });
});
