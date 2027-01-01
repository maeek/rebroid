import { TargetOperationError } from '../../../workflow-targets/contracts/machine-ports';

export const apkRefused = (reason: string | null, cause?: unknown) =>
  new TargetOperationError(
    `Android did not install the APK${reason ? ` (${reason})` : ''}.`,
    'failed',
    { cause },
  );

export const apkInstallUnanswered = (cause: unknown) =>
  new TargetOperationError(
    'The installation may have finished: Android did not answer in time. Rebroid does not repeat it.',
    'uncertain',
    { cause, timedOut: true },
  );
