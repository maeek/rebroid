import {
  applyDecorators,
  createParamDecorator,
  type ExecutionContext,
} from '@nestjs/common';
import { ApiHeader } from '@nestjs/swagger';
import { workspaceCallerHeaders } from '@rebroid/core/access/headers';
import {
  callerHeaderDocs,
  readCaller,
  readGroupIds,
  requestHeaders,
} from '../../common/caller-headers';
import type { Caller } from './caller';

export const CallerParam = createParamDecorator(
  (_data: unknown, context: ExecutionContext): Caller => {
    const headers = requestHeaders(context);
    return {
      ...readCaller(headers, workspaceCallerHeaders),
      groupIds: readGroupIds(headers[workspaceCallerHeaders.groups]),
    };
  },
);

/** Documents the caller headers on a controller or route. */
export const ApiCallerHeaders = () =>
  applyDecorators(
    ...callerHeaderDocs(workspaceCallerHeaders, 'workspaces'),
    ApiHeader({
      name: workspaceCallerHeaders.groups,
      required: false,
      description:
        'The ids of the account groups of the caller, separated by commas. Without it the caller has none, and may use only the templates for everyone.',
    }),
  );
