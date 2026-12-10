import { ConflictException } from '@nestjs/common';
import type { AndroidApplication } from '../../android-application.entity';
import { AndroidApplicationStatus } from '../../contracts/android-application-status';
import { errorBody } from '../../../common/errors/error-body';

export type RunningAndroidApplication = AndroidApplication & {
  containerId: string;
};

export function assertRunningApplication(
  app: AndroidApplication,
): asserts app is RunningAndroidApplication {
  if (!app.containerId || app.status !== AndroidApplicationStatus.Running) {
    throw new ConflictException(
      errorBody(
        'application_not_running',
        'Start the app before using its runtime tools.',
      ),
    );
  }
}
