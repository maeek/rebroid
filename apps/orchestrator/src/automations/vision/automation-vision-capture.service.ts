import { Inject, Injectable } from '@nestjs/common';
import type {
  ScreenPicture,
  ScreenPort,
  ScreenUiTree,
} from '../../workflow-targets/contracts/screen-ports';
import type { AutomationCommandContext } from '../commands/automation-command.types';
import { optimizeAiScreenshot } from '../ai/automation-ai-screenshot.utils';
import {
  AUTOMATION_OCR,
  type AutomationOcrResult,
  type AutomationOcrPort,
} from './automation-ocr.port';

export interface AutomationVisionCapture {
  screenshot: ScreenPicture;
  aiImage: Awaited<ReturnType<typeof optimizeAiScreenshot>>;
  ui: ScreenUiTree;
  ocr: AutomationOcrResult;
}

const readUi = async (
  screen: ScreenPort,
  signal?: AbortSignal,
): Promise<ScreenUiTree> => {
  try {
    return (await screen.readUi?.(signal)) ?? { status: 'failed' };
  } catch (error) {
    return {
      status: 'failed',
      error:
        error instanceof Error ? error.message : 'UI hierarchy dump failed.',
    };
  }
};

@Injectable()
export class AutomationVisionCaptureService {
  constructor(
    @Inject(AUTOMATION_OCR) private readonly ocr: AutomationOcrPort,
  ) {}

  async capture(
    context: Pick<
      AutomationCommandContext,
      'abortSignal' | 'recordOcrExchange' | 'withTarget'
    > & { screen: ScreenPort },
    deadline?: number,
  ): Promise<AutomationVisionCapture> {
    const { abortSignal, withTarget, recordOcrExchange } = context;
    abortSignal?.throwIfAborted();
    // Capturing both together keeps the image and hierarchy close in time.
    // Both settle before the target is released, even when one fails.
    const readScreen = async (screen: ScreenPort) => {
      const [screenshot, ui] = await Promise.allSettled([
        screen.capture(abortSignal),
        readUi(screen, abortSignal),
      ]);
      if (screenshot.status === 'rejected') throw screenshot.reason;
      if (ui.status === 'rejected') throw ui.reason;
      return { screenshot: screenshot.value, ui: ui.value };
    };
    const { screenshot, ui } = await (withTarget
      ? withTarget(abortSignal, readScreen)
      : readScreen(context.screen));
    abortSignal?.throwIfAborted();
    const [aiImage, { result: ocr, trace }] = await Promise.all([
      optimizeAiScreenshot(screenshot),
      this.ocr.recognize(screenshot, abortSignal, deadline),
    ]);
    if (trace) recordOcrExchange?.(ocr, trace, screenshot);
    abortSignal?.throwIfAborted();
    return { screenshot, aiImage, ui, ocr };
  }
}
