import { describe, it, expect, vi } from 'vitest';
import { AutomationVisionCaptureService } from './automation-vision-capture.service';
import type { AutomationOcrPort } from './automation-ocr.port';
import type {
  ScreenPort,
  ScreenUiTree,
} from '../../workflow-targets/contracts/screen-ports';

describe('AutomationVisionCaptureService', () => {
  const ocr = { recognize: vi.fn() } as unknown as AutomationOcrPort;
  const service = new AutomationVisionCaptureService(ocr);

  it('keeps the target until the UI dump settles when the screenshot fails', async () => {
    let finishDump!: () => void;
    const dumpSettled = vi.fn();
    const readUi = vi.fn(
      () =>
        new Promise<ScreenUiTree>((resolve) => {
          finishDump = () => {
            dumpSettled();
            resolve({ status: 'available', xml: '<hierarchy/>' });
          };
        }),
    );
    const screen: ScreenPort = {
      capture: vi.fn().mockRejectedValue(new Error('screencap failed')),
      readUi,
      identity: () => 'run-1',
    };
    let released = false;
    const withTarget = async <T>(
      _signal: AbortSignal | undefined,
      operation: (screen: ScreenPort) => Promise<T>,
    ) => {
      try {
        return await operation(screen);
      } finally {
        released = true;
      }
    };

    const capture = service.capture({ screen, withTarget });
    await new Promise((resolve) => setImmediate(resolve));
    expect(readUi).toHaveBeenCalled();
    expect(released).toBe(false);

    finishDump();
    await expect(capture).rejects.toThrow('screencap failed');
    expect(dumpSettled).toHaveBeenCalled();
    expect(released).toBe(true);
  });

  it('takes a picture of a machine that has no UI tree', async () => {
    const screenshot = {
      mimeType: 'image/png',
      dataUrl: '',
      capturedAt: 'now',
    };
    vi.mocked(ocr.recognize).mockResolvedValue({
      result: { status: 'available', detections: [] },
    } as never);

    await expect(
      service.capture({
        screen: { capture: async () => screenshot, identity: () => 'run-1' },
      }),
    ).resolves.toMatchObject({ screenshot, ui: { status: 'failed' } });
  });
});
