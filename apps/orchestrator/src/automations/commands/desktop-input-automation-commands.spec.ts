import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { TargetAdapters } from '../../workflow-targets/contracts/workflow-targets.port';
import { commandRegistry } from '../testing/command-registry';

const registry = commandRegistry();

describe('desktop input commands', () => {
  const desktopInput = {
    click: vi.fn(async () => undefined),
    scroll: vi.fn(async () => undefined),
    press: vi.fn(async () => undefined),
  };
  const ports = {
    desktopInput,
    pointer: {
      size: async () => ({ width: 1280, height: 800 }),
      tap: vi.fn(),
      swipe: vi.fn(),
    },
  } satisfies TargetAdapters;

  beforeEach(() => vi.clearAllMocks());

  it('clicks once with the left button unless the step says otherwise', async () => {
    await registry.execute('mouse.click', { x: 0, y: 1 }, ports);
    await registry.execute(
      'mouse.click',
      { x: 0.5, y: 0.5, button: 'right', clicks: 2 },
      ports,
    );
    expect(desktopInput.click.mock.calls).toEqual([
      [{ x: 0, y: 799, button: 'left', clicks: 1 }, undefined],
      [{ x: 640, y: 400, button: 'right', clicks: 2 }, undefined],
    ]);
  });

  it('scrolls down in the middle of the screen unless the step says otherwise', async () => {
    await registry.execute('mouse.scroll', {}, ports);
    expect(desktopInput.scroll).toHaveBeenCalledWith(
      { x: 640, y: 400, direction: 'down', notches: 3 },
      undefined,
    );
  });

  it('presses a combination as often as the step says', async () => {
    const { summary } = await registry.execute(
      'keyboard.press',
      { keys: 'Alt+Tab', times: 2 },
      ports,
    );
    expect(desktopInput.press).toHaveBeenCalledWith(
      { modifiers: ['AltLeft'], key: { code: 'Tab' } },
      2,
      undefined,
    );
    expect(summary).toBe('Pressed Alt+Tab 2 times.');
  });

  it.each(['', 'Ctrl+', 'Hyper+A', 'save'])(
    'refuses the keys "%s" when the workflow is saved',
    (keys) => {
      expect(() => registry.normalizeInput('keyboard.press', { keys })).toThrow(
        'plus sign between them',
      );
    },
  );
});

it.each(['ai.run', 'vision.observe', 'vision.locate'])(
  'keeps %s, which expects Android, away from a desktop',
  (uses) => {
    expect(registry.needsOf(uses)).toContain('ai');
  },
);
