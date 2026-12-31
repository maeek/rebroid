import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import { remoteDesktopCallerHeaders } from '@rebroid/core/access/headers';
import { readCaller, requestHeaders } from '../../common/caller-headers';
import type { Caller } from './caller';

export const CallerParam = createParamDecorator(
  (_data: unknown, context: ExecutionContext): Caller =>
    readCaller(requestHeaders(context), remoteDesktopCallerHeaders),
);
