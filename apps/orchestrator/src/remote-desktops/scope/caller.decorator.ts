import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import { remoteDesktopCallerHeaders } from '@rebroid/core/access/headers';
import {
  readCaller,
  readGroupIds,
  requestHeaders,
} from '../../common/caller-headers';
import type { Caller } from './caller';

export const CallerParam = createParamDecorator(
  (_data: unknown, context: ExecutionContext): Caller => {
    const headers = requestHeaders(context);
    return {
      ...readCaller(headers, remoteDesktopCallerHeaders),
      groupIds: readGroupIds(headers[remoteDesktopCallerHeaders.groups]),
    };
  },
);
