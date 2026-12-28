import {
  applyDecorators,
  createParamDecorator,
  type ExecutionContext,
} from '@nestjs/common';
import { remoteDesktopCallerHeaders } from '@rebroid/core/access/headers';
import {
  callerHeaderDocs,
  readCaller,
  requestHeaders,
} from '../../common/caller-headers';
import type { Caller } from './caller';

export const CallerParam = createParamDecorator(
  (_data: unknown, context: ExecutionContext): Caller =>
    readCaller(requestHeaders(context), remoteDesktopCallerHeaders),
);

/** Documents the caller headers on a controller or route. */
export const ApiCallerHeaders = () =>
  applyDecorators(
    ...callerHeaderDocs(remoteDesktopCallerHeaders, 'remote desktops'),
  );
