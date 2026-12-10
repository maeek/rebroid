import { AutomationVisionCaptureService } from './automation-vision-capture.service';
import type { AutomationOcrPort } from './automation-ocr.port';
import type { AutomationCommandContext } from '../commands/automation-command.types';

describe('AutomationVisionCaptureService', () => {
  const ocr = { recognize: jest.fn() } as unknown as AutomationOcrPort;
  const service = new AutomationVisionCaptureService(ocr);

  it('keeps the target until the UI dump settles when the screenshot fails', async () => {
    let finishDump!: () => void;
    const dumpSettled = jest.fn();
    const adb = {
      screenshot: jest.fn().mockRejectedValue(new Error('screencap failed')),
      dumpUi: jest.fn(
        () =>
          new Promise((resolve) => {
            finishDump = () => {
              dumpSettled();
              resolve({ status: 'available', xml: '<hierarchy/>' });
            };
          }),
      ),
    };
    let released = false;
    const withTarget = async <T>(
      _signal: AbortSignal | undefined,
      operation: (app: AutomationCommandContext['app']) => Promise<T>,
    ) => {
      try {
        return await operation({
          id: 'app-1',
        } as AutomationCommandContext['app']);
      } finally {
        released = true;
      }
    };

    const capture = service.capture({
      app: { id: 'app-1' },
      adb,
      withTarget,
    } as unknown as AutomationCommandContext);
    await new Promise((resolve) => setImmediate(resolve));
    expect(adb.dumpUi).toHaveBeenCalled();
    expect(released).toBe(false);

    finishDump();
    await expect(capture).rejects.toThrow('screencap failed');
    expect(dumpSettled).toHaveBeenCalled();
    expect(released).toBe(true);
  });
});
