import { describe, it, expect } from 'vitest';
import { ConsoleAutomationState } from './console-automation-state';

const ref = { hostId: 'a', uuid: 'a0000000-0000-4000-8000-000000000001' };

describe('ConsoleAutomationState', () => {
  it('blocks viewers for a run from the first hold to the last, connected or not', () => {
    const state = new ConsoleAutomationState();
    const seen: string[] = [];
    state.subscribe((_, view) =>
      seen.push(`${view.automation} ${view.viewerInput}`),
    );

    state.activate(ref, 'block');
    const first = state.blockForRun(ref);
    state.deactivate(ref);
    const second = state.blockForRun(ref);
    first();
    first();
    expect(state.holdOf(ref)).toEqual({ resizeLocked: true, blockInput: true });
    expect(state.activeViews()).toHaveLength(1);
    second();

    expect(state.holdOf(ref)).toEqual({
      resizeLocked: false,
      blockInput: false,
    });
    expect(state.activeViews()).toEqual([]);
    expect(seen).toEqual(['active block', 'idle allow']);
  });
});
