import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import {
  requestSourceHeader,
  requestSources,
} from '@rebroid/core/access/headers';
import { requestHeaders } from './caller-headers';

/** Whether an API token asks. A request that does not say it is from the console counts as one of a token. */
export const ByApiToken = createParamDecorator(
  (_: unknown, context: ExecutionContext): boolean =>
    requestHeaders(context)[requestSourceHeader] !== requestSources.console,
);
