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
  requestHeaders,
} from '../../common/caller-headers';
import type { Caller } from './caller';

const groupId = /^[A-Za-z0-9_-]{1,200}$/;

/** Fewer groups only offer less, so what is no group id is left out. */
const groupsOf = (header: string | string[] | undefined) =>
  typeof header === 'string'
    ? header
        .split(',')
        .map((id) => id.trim())
        .filter((id) => groupId.test(id))
    : [];

export const CallerParam = createParamDecorator(
  (_data: unknown, context: ExecutionContext): Caller => {
    const headers = requestHeaders(context);
    return {
      ...readCaller(headers, workspaceCallerHeaders),
      groupIds: groupsOf(headers[workspaceCallerHeaders.groups]),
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
