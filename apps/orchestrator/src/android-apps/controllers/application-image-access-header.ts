import {
  BadRequestException,
  createParamDecorator,
  type ExecutionContext,
} from '@nestjs/common';
import {
  applicationImageAccessValues,
  type ApplicationImageAccess,
} from '../lifecycle/utils/application-image-access';

const headerName = 'x-rebroid-image-access';

export const ImageAccess = createParamDecorator(
  (_data: unknown, context: ExecutionContext): ApplicationImageAccess => {
    const value = context.switchToHttp().getRequest<{
      headers: Record<string, unknown>;
    }>().headers[headerName];
    // A caller that does not say what the account may do gets nothing.
    if (value === undefined) return 'none';
    const access = applicationImageAccessValues.find(
      (candidate) => candidate === value,
    );
    if (!access)
      throw new BadRequestException('Invalid application image access.');
    return access;
  },
);
