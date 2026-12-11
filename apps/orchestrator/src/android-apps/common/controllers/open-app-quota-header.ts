import {
  BadRequestException,
  createParamDecorator,
  type ExecutionContext,
} from '@nestjs/common';
import { ApiHeader } from '@nestjs/swagger';
import {
  parseRuntimeQuotaHeader,
  runtimeQuotaHeaders,
} from '@rebroid/core/android/runtime-quota';

const headerName = runtimeQuotaHeaders.maxOpenApps;

export const ApiOpenAppQuota = () =>
  ApiHeader({
    name: headerName,
    required: false,
    description: 'Open application limit supplied by the trusted web service.',
    schema: { type: 'integer', minimum: 0 },
  });

export const OpenAppQuota = createParamDecorator(
  (_data: unknown, context: ExecutionContext): number | undefined => {
    const limit = parseRuntimeQuotaHeader(
      context.switchToHttp().getRequest<{
        headers: Record<string, unknown>;
      }>().headers[headerName],
    );
    if (limit === null)
      throw new BadRequestException('Invalid open application limit.');
    return limit;
  },
);
