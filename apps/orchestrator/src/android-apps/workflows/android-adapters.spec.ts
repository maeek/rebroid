import { describe, it, expect, vi } from 'vitest';
import sharp from 'sharp';
import { connectedPorts, managedPorts } from '../testing/android-ports';
import { deviceIdentity } from './android-adapters';

const phone = { id: 'phone', attachmentId: 'attachment-1' };
const managed = {
  id: 'app',
  containerId: 'container',
  containerName: 'rebroid-app',
  networkName: 'rebroid-net',
  adbPort: 5555,
  lastStartedAt: new Date(7),
};

describe('the ports of Android devices', () => {
  it('name one run of a device', () => {
    // Stored runs hold hashes of these.
    expect(deviceIdentity(managed as never)).toBe(
      'app|container|rebroid-app|rebroid-net|5555|7',
    );
    expect(deviceIdentity({ kind: 'external', ...phone } as never)).toBe(
      'external|phone|attachment-1',
    );
    expect(managedPorts(managed).screen?.identity()).not.toBe(
      managedPorts({ ...managed, containerId: 'other' }).screen?.identity(),
    );
  });

  it('measure the pointer on a picture of the screen', async () => {
    const png = await sharp({
      create: { width: 30, height: 40, channels: 3, background: '#000' },
    })
      .png()
      .toBuffer();
    const dataUrl = `data:image/png;base64,${png.toString('base64')}`;
    const { pointer } = connectedPorts(phone, {
      adb: { screenshot: async () => ({ dataUrl }) },
    });
    await expect(pointer?.size()).resolves.toEqual({ width: 30, height: 40 });
  });

  it.each([
    [{ installed: true, launched: true }, null],
    [{ installed: true, launched: false }, 'Launcher activity failed.'],
    [{ installed: false, launched: false }, 'Package is not installed.'],
  ])('launch a package on a connected device: %j', async (answer, reason) => {
    const launchPackage = vi.fn().mockResolvedValue(answer);
    const { android } = connectedPorts(phone, { adb: { launchPackage } });
    await expect(
      android?.launchPackage('com.example', { timeoutMs: 1_000 }),
    ).resolves.toEqual({ ...answer, reason });
    expect(launchPackage).toHaveBeenCalledWith(
      expect.objectContaining(phone),
      'com.example',
      expect.any(AbortSignal),
    );
  });
});
