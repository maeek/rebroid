import { ConflictException } from '@nestjs/common';
import type { AndroidApplication } from '../../android-application.entity';
import { AndroidApplicationStatus } from '../../contracts/android-application-status';
import { errorBody } from '../../../common/errors/error-body';

export function assertMutableApplication(
  app: Pick<AndroidApplication, 'status'>,
) {
  if (app.status === AndroidApplicationStatus.Removing) {
    throw new ConflictException(
      errorBody(
        'application_removing',
        'This app is being removed, so it cannot be changed.',
      ),
    );
  }
  if (app.status === AndroidApplicationStatus.Removed) {
    throw new ConflictException(
      errorBody('application_removing', 'Removed apps cannot be changed.'),
    );
  }
}
