import { describe, it, expect, vi } from 'vitest';
import { managedPorts } from '../../android-apps/testing/android-ports';
import { createAndroidDeviceControlAutomationCommands } from './android-device-control-automation-commands';

describe('android device control automation commands', () => {
  it.each([
    ['android.expandQuickSettings', 'expand-settings'],
    ['android.collapsePanels', 'collapse-panels'],
  ])('wraps %s as a viewer control command', async (uses, viewerCommand) => {
    const viewerControl = vi.fn(async () => undefined);
    const command = createAndroidDeviceControlAutomationCommands().find(
      (item) => item.uses === uses,
    );

    await expect(
      command?.execute(
        {},
        managedPorts({ id: 'app_1' }, { display: { viewerControl } }),
      ),
    ).resolves.toEqual({
      summary: expect.any(String),
    });
    expect(viewerControl).toHaveBeenCalledWith(
      { id: 'app_1' },
      viewerCommand,
      undefined,
    );
  });
});
