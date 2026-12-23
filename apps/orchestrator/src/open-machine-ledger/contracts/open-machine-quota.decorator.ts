import {
  BadRequestException,
  createParamDecorator,
  type ExecutionContext,
} from '@nestjs/common';
import { ApiHeader } from '@nestjs/swagger';
import {
  parseRuntimeQuotaHeader,
  runtimeQuotaHeaders,
} from '@rebroid/core/machines/runtime-quota';

// The web service sends one open-machine limit for devices and machines alike.
const headerName = runtimeQuotaHeaders.maxOpenApps;

/** Documents the open-machine limit header on a route that can start a machine. */
export const ApiOpenMachineQuota = () =>
  ApiHeader({
    name: headerName,
    required: false,
    description:
      'The owner’s open-machine limit, supplied by the trusted web service. Starts past it are refused.',
    schema: { type: 'integer', minimum: 0 },
  });

/** The limit the web service passed, or undefined when it passed none. */
export const OpenMachineQuota = createParamDecorator(
  (_data: unknown, context: ExecutionContext): number | undefined => {
    const limit = parseRuntimeQuotaHeader(
      context.switchToHttp().getRequest<{ headers: Record<string, unknown> }>()
        .headers[headerName],
    );
    if (limit === null)
      throw new BadRequestException('Invalid open machine limit.');
    return limit;
  },
);
