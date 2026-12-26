import { ForbiddenException } from '@nestjs/common';
import { errorBody } from '../../common/errors/error-body';
import type { Caller } from './caller';

/** Only administrators decide what accounts can start. */
export const assertManager = ({ scope }: Caller) => {
  if (scope !== 'all')
    throw new ForbiddenException(
      errorBody(
        'scope_forbidden',
        'Container templates and image registries are managed by administrators.',
      ),
    );
};
