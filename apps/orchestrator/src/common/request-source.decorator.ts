import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import {
  readRequestSource,
  requestSourceHeader,
  type RequestSource,
} from '@rebroid/core/access/headers';
import { requestHeaders } from './caller-headers';

/** Who asks: a person in the console, an API token or an AI assistant. A request that does not say it counts as one of a token. */
export const AskedBy = createParamDecorator(
  (_: unknown, context: ExecutionContext): RequestSource =>
    readRequestSource(requestHeaders(context)[requestSourceHeader]),
);
