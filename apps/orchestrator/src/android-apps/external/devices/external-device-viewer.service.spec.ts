import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import sharp from 'sharp';
import { FeatureFlagsService } from '../../../feature-flags/feature-flags.service';
import { ExternalAdbBrokerClient } from './external-adb-broker.client';
import { ExternalAndroidDevicesService } from './external-android-devices.service';
import { ExternalDeviceViewerService } from './external-device-viewer.service';

describe('external attachment viewer admission', () => {
  const id = 'device';
  const owner = 'owner';
  const attachment = 'verified';
  const makeDevice = (attachmentId = attachment) => ({
    id,
    ownerUserId: owner,
    connection: { state: 'ready', attachmentId },
  });
  const get = vi.fn();
  const screenshot = vi.fn();
  const createViewer = vi.fn();
  const desktopMode = vi.fn();
  const recordAttachmentActivity = vi.fn();
  const broker = {
    enabled: true,
    screenshot,
    createViewer,
    desktopMode,
    synchronizeViewerFeatures: vi.fn(),
  };
  const service = new ExternalDeviceViewerService(
    {
      get,
      recordAttachmentActivity,
    } as unknown as ExternalAndroidDevicesService,
    broker as unknown as ExternalAdbBrokerClient,
    {
      assertEnabled: vi.fn(),
      getManifest: () => ({ revision: 1, features: [] }),
    } as unknown as FeatureFlagsService,
  );

  beforeEach(() => {
    vi.resetAllMocks();
    get.mockResolvedValue(makeDevice());
    broker.synchronizeViewerFeatures.mockResolvedValue({ revision: 1 });
  });

  it('withholds output if the attachment is replaced during capture', async () => {
    get
      .mockResolvedValueOnce(makeDevice())
      .mockResolvedValueOnce(makeDevice('replacement'));
    screenshot.mockResolvedValue({ pngBase64: 'image' });
    await expect(
      service.tool(id, owner, attachment, 'screenshot'),
    ).rejects.toMatchObject({ status: 409 });
    expect(screenshot).toHaveBeenCalledWith(id, attachment);
    expect(get).toHaveBeenCalledWith(id, {
      userId: owner,
      administrator: false,
    });
  });

  it('makes a small WebP of the screen for lists', async () => {
    const png = await sharp({
      create: { width: 1080, height: 2400, channels: 3, background: '#123456' },
    })
      .png()
      .toBuffer();
    screenshot.mockResolvedValue({ pngBase64: png.toString('base64') });
    await expect(service.preview(id, owner, attachment)).resolves.toEqual({
      webpBase64: expect.stringMatching(/^UklGR/),
      width: 216,
      height: 480,
    });
    screenshot.mockResolvedValue({ pngBase64: 'image' });
    await expect(service.preview(id, owner, attachment)).rejects.toMatchObject({
      status: 502,
    });
  });

  it('rejects a stale viewer request before contacting the broker', async () => {
    get.mockResolvedValue(makeDevice('replacement'));
    await expect(
      service.open(id, owner, attachment, ['control']),
    ).rejects.toMatchObject({ status: 409 });
    expect(createViewer).not.toHaveBeenCalled();
  });

  it('keeps attachment grants owner-scoped for administrators', async () => {
    await expect(
      service.open(id, 'other-admin', attachment, ['control'], true),
    ).rejects.toMatchObject({ status: 404 });
    expect(createViewer).not.toHaveBeenCalled();
  });

  it('reports audio support from the admitted session capabilities', async () => {
    createViewer.mockResolvedValue({
      session: {
        id: 'session',
        viewerPath: '/viewer',
        capabilities: ['video', 'audio'],
      },
    });
    await expect(service.open(id, owner, attachment, [])).resolves.toEqual({
      id: 'session',
      viewerPath: '/viewer',
      audioSupported: true,
      display: 'phone',
    });
    createViewer.mockResolvedValue({
      session: {
        id: 'session',
        viewerPath: '/viewer',
        capabilities: ['video'],
      },
    });
    await expect(
      service.open(id, owner, attachment, []),
    ).resolves.toMatchObject({ audioSupported: false });
  });

  it('opens the phone screen without a desktop display by default', async () => {
    createViewer.mockResolvedValue({
      session: { id: 'session', viewerPath: '/viewer', capabilities: [] },
    });
    await service.open(id, owner, attachment, ['control']);
    expect(createViewer).toHaveBeenCalledWith(
      id,
      owner,
      attachment,
      ['video', 'audio', 'control'],
      undefined,
    );
  });

  it('refuses extra displays for an attachment that did not report them', async () => {
    await expect(
      service.open(id, owner, attachment, [], false, 'dex'),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      service.open(id, owner, attachment, [], false, 'second'),
    ).rejects.toMatchObject({
      status: 409,
      response: { code: 'external_desktop_unavailable' },
    });
    expect(createViewer).not.toHaveBeenCalled();
  });

  it('opens a second display on a phone without DeX', async () => {
    get.mockResolvedValue({
      ...makeDevice(),
      connection: {
        state: 'ready',
        attachmentId: attachment,
        virtualDisplays: true,
      },
    });
    createViewer.mockResolvedValue({
      session: { id: 'session', viewerPath: '/viewer', capabilities: [] },
    });
    await expect(
      service.open(id, owner, attachment, [], false, 'dex'),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      service.open(id, owner, attachment, [], false, 'second'),
    ).resolves.toMatchObject({
      display: 'second',
      displaySize: { width: 1920, height: 1080, dpi: 240 },
    });
    expect(createViewer).toHaveBeenCalledWith(
      id,
      owner,
      attachment,
      ['video', 'audio'],
      {
        name: 'Second display',
        newDisplay: { width: 1920, height: 1080, dpi: 240 },
      },
    );
  });

  it.each([
    ['37', true, true],
    ['37', false, false],
    ['36', true, false],
  ])(
    'asks a phone with SDK %s for the Android desktop: %s, gets it: %s',
    async (sdk, wanted, shown) => {
      get.mockResolvedValue({
        ...makeDevice(),
        connection: {
          state: 'ready',
          attachmentId: attachment,
          virtualDisplays: true,
          profile: { sdk },
        },
      });
      createViewer.mockResolvedValue({
        session: { id: 'session', viewerPath: '/viewer', capabilities: [] },
      });
      const size = { width: 1920, height: 1080, dpi: 240 };
      const opened = await service.open(
        id,
        owner,
        attachment,
        [],
        false,
        'second',
        wanted,
      );
      expect(opened.displaySize).toEqual(size);
      expect(createViewer.mock.calls[0][4]).toEqual({
        name: 'Second display',
        newDisplay: shown ? { ...size, desktopMode: true } : size,
      });
    },
  );

  it('opens only a DeX desktop display when the attachment supports it', async () => {
    get.mockResolvedValue({
      ...makeDevice(),
      connection: {
        state: 'ready',
        attachmentId: attachment,
        desktopMode: 'samsung-dex',
      },
    });
    createViewer.mockResolvedValue({
      session: { id: 'session', viewerPath: '/viewer', capabilities: [] },
    });
    await expect(
      service.open(id, owner, attachment, [], false, 'dex'),
    ).resolves.toMatchObject({
      display: 'dex',
      displaySize: { width: 1920, height: 1080, dpi: 160 },
    });
    expect(createViewer).toHaveBeenCalledWith(
      id,
      owner,
      attachment,
      ['video', 'audio'],
      {
        name: 'DeX desktop',
        newDisplay: { width: 1920, height: 1080, dpi: 160 },
      },
    );
  });

  it('reports the live desktop check with what the console stored', async () => {
    const report = {
      checkedAt: '2026-12-11T16:40:00.000Z',
      manufacturer: 'samsung',
      model: 'SM-S931B',
      androidRelease: '16',
      sdk: '36',
      oneUi: '',
      dexPackages: ['com.samsung.android.desktopmode'],
      virtualDisplays: true,
      desktopMode: 'samsung-dex',
      attachmentDesktopMode: null,
      attachmentVirtualDisplays: false,
      reason: null,
    };
    desktopMode.mockResolvedValue(report);
    await expect(service.desktopMode(id, owner, attachment)).resolves.toEqual({
      ...report,
      recordedDesktopMode: null,
      recordedVirtualDisplays: false,
    });
    expect(desktopMode).toHaveBeenCalledWith(id, attachment);
  });

  it('explains a broker that predates the desktop check', async () => {
    desktopMode.mockRejectedValue(new NotFoundException());
    await expect(
      service.desktopMode(id, owner, attachment),
    ).rejects.toMatchObject({
      status: 409,
      response: { code: 'external_adb_broker_outdated' },
    });
  });
});
