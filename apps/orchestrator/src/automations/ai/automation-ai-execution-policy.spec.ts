import { describe, it, expect } from 'vitest';
import {
  resolveActionCommand,
  expectsScreenChange,
} from './automation-ai-action-policy';
import { validatedEscalationCommand } from './automation-ai-capability-policy';

describe('automation AI execution policy', () => {
  it('refreshes the screen after writing the clipboard without requiring a visual change', () => {
    const action = resolveActionCommand(
      {
        type: 'invoke_capability',
        uses: 'clipboard.write',
        input: { text: 'Żappka' },
      },
      { candidates: [] },
    );
    expect(action?.screenMutating).toBe(true);
    expect(action && expectsScreenChange(action)).toBe(false);
  });

  it('allows only validated read-only shell escalation commands', () => {
    expect(validatedEscalationCommand('getprop', ['ro.product.model'])).toBe(
      'getprop ro.product.model',
    );
    expect(validatedEscalationCommand('settings', ['put', 'secure', 'x'])).toBe(
      null,
    );
    expect(validatedEscalationCommand('sh', ['-c', 'id'])).toBeNull();
    expect(validatedEscalationCommand('getprop', ['value;rm'])).toBeNull();
  });
});
