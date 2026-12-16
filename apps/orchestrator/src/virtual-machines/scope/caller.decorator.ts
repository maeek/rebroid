import {
  BadRequestException,
  createParamDecorator,
  type ExecutionContext,
} from '@nestjs/common';
import { applyDecorators } from '@nestjs/common';
import { ApiHeader } from '@nestjs/swagger';
import type { Caller } from './caller';

export const callerUserHeader = 'x-rebroid-vm-user';
export const callerScopeHeader = 'x-rebroid-vm-scope';
const maxUserIdLength = 200;

type Headers = Record<string, string | string[] | undefined>;

/**
 * Reads the caller from the headers the web BFF sets after it authorizes the
 * account (the shared-secret guard has already admitted the BFF). A missing
 * scope means `owner`: only `all` widens what is visible.
 */
export const callerFromHeaders = (headers: Headers): Caller => {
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
  if (scope === undefined || scope === 'owner')
    return { userId, scope: 'owner' };
  if (scope === 'all') return { userId, scope: 'all' };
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
        'all (administrators) or owner. Without it the caller sees only machines it owns.',
      schema: { type: 'string', enum: ['all', 'owner'] },
    }),
  );
