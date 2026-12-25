import {
  applyDecorators,
  BadRequestException,
  createParamDecorator,
  type ExecutionContext,
} from '@nestjs/common';
import { ApiHeader } from '@nestjs/swagger';
import type { Caller } from './caller';

const callerUserHeader = 'x-rebroid-workspace-caller';
const callerScopeHeader = 'x-rebroid-workspace-scope';
const callerGroupsHeader = 'x-rebroid-workspace-groups';
const maxUserIdLength = 200;
const groupId = /^[A-Za-z0-9_-]{1,200}$/;

type Headers = Record<string, string | string[] | undefined>;

/** Fewer groups only offer less, so what is no group id is left out. */
const groupsOf = (header: Headers[string]) =>
  typeof header === 'string'
    ? header
        .split(',')
        .map((id) => id.trim())
        .filter((id) => groupId.test(id))
    : [];

/**
 * Reads the caller from the headers the web BFF sets after it authorizes the
 * account (the shared-secret guard has already admitted the BFF). A missing
 * scope means `owner`: only `all` widens what is visible.
 */
const callerFromHeaders = (headers: Headers): Caller => {
  const userId = headers[callerUserHeader];
  if (
    typeof userId !== 'string' ||
    !userId ||
    userId.length > maxUserIdLength
  ) {
    throw new BadRequestException(
      `The ${callerUserHeader} header is required.`,
    );
  }
  const scope = headers[callerScopeHeader];
  const groupIds = groupsOf(headers[callerGroupsHeader]);
  if (scope === undefined || scope === 'owner')
    return { userId, scope: 'owner', groupIds };
  if (scope === 'all') return { userId, scope: 'all', groupIds };
  throw new BadRequestException(
    `The ${callerScopeHeader} header must be "all" or "owner".`,
  );
};

export const CallerParam = createParamDecorator(
  (_data: unknown, context: ExecutionContext): Caller =>
    callerFromHeaders(
      context.switchToHttp().getRequest<{ headers: Headers }>().headers,
    ),
);

/** Documents the caller headers on a controller or route. */
export const ApiCallerHeaders = () =>
  applyDecorators(
    ApiHeader({
      name: callerUserHeader,
      required: true,
      description: 'The calling user, set by the trusted web service.',
    }),
    ApiHeader({
      name: callerScopeHeader,
      required: false,
      description:
        'all (administrators) or owner. Without it the caller sees only workspaces it owns.',
      schema: { type: 'string', enum: ['all', 'owner'] },
    }),
    ApiHeader({
      name: callerGroupsHeader,
      required: false,
      description:
        'The ids of the account groups of the caller, separated by commas. Without it the caller has none, and may use only the templates for everyone.',
    }),
  );
