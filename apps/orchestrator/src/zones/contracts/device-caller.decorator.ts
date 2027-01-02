import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import { deviceCallerHeaders } from '@rebroid/core/access/headers';
import {
  readCaller,
  readGroupIds,
  requestHeaders,
} from '../../common/caller-headers';
import type { ZoneMember } from './zones.port';

/** The account that creates or starts a device. */
export const DeviceCaller = createParamDecorator(
  (_data: unknown, context: ExecutionContext): ZoneMember => {
    const headers = requestHeaders(context);
    return {
      ...readCaller(headers, deviceCallerHeaders),
      groupIds: readGroupIds(headers[deviceCallerHeaders.groups]),
    };
  },
);
