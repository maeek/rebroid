import { describe, it, expect, beforeEach, vi } from 'vitest';
import { managedPorts } from '../../android-apps/testing/android-ports';
import type { TargetAdapters } from '../../workflow-targets/contracts/workflow-targets.port';
import sharp from 'sharp';
import { createAndroidInputAutomationCommands } from './android-input-automation-commands';
import type { AutomationCommandContext } from './automation-command.types';

describe('normalized Android input commands', () => {
  const swipeInput = {
    start: { x: 0.5, y: 0.9 },
    end: { x: 0.5, y: 0.15 },
    durationMs: 500,
  };
  const commands = createAndroidInputAutomationCommands();
  const app = { id: 'app-1' };
  const screenshot = vi.fn();
  const tap = vi.fn();
  const swipe = vi.fn();
  const context: AutomationCommandContext & TargetAdapters = managedPorts(app, {
    adb: { screenshot, tap, swipe },
  });

  beforeEach(() => vi.resetAllMocks());

  it.each([
    ['screen.tap', { x: 0.5, y: 0.5 }],
    ['screen.swipe', swipeInput],
  ])(
    'rejects %s before dispatch when the screenshot cannot be decoded',
    async (uses, input) => {
      screenshot.mockResolvedValue({
        dataUrl: 'data:image/png;base64,aW52YWxpZA==',
      });
      const command = commands.find((command) => command.uses === uses)!;

      await expect(command.execute(input, context)).rejects.toThrow(
        'Could not determine Android display dimensions from the screenshot.',
      );
      expect(tap).not.toHaveBeenCalled();
      expect(swipe).not.toHaveBeenCalled();
    },
  );

  it('uses the screenshot dimensions for the app drawer swipe', async () => {
    const png = await sharp({
      create: { width: 100, height: 200, channels: 3, background: '#000' },
    })
      .png()
      .toBuffer();
    screenshot.mockResolvedValue({
      dataUrl: `data:image/png;base64,${png.toString('base64')}`,
    });
    const command = commands.find(
      (command) => command.uses === 'screen.swipe',
    )!;

    await command.execute(swipeInput, context);

    expect(swipe).toHaveBeenCalledWith(
      app,
      { x1: 50, y1: 179, x2: 50, y2: 30, durationMs: 500 },
      undefined,
    );
  });

  it('measures an AI gesture against the observation it was chosen on', async () => {
    const command = commands.find((command) => command.uses === 'screen.tap')!;

    await command.execute({ x: 0.25, y: 0.5 }, {
      ...context,
      visionSnapshot: { aiImage: { width: 1080, height: 2400 } },
    } as never);

    expect(screenshot).not.toHaveBeenCalled();
    expect(tap).toHaveBeenCalledWith(app, 270, 1200, undefined);
  });
});
