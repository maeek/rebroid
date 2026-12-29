import { BadRequestException, type ExecutionContext } from '@nestjs/common';
import { ApiHeader } from '@nestjs/swagger';

type RequestHeaders = Record<string, string | string[] | undefined>;
/** The headers that name a caller. Each kind of machine has its own. */
type CallerHeaders = { user: string; scope: string };

const maxUserIdLength = 200;

export const requestHeaders = (context: ExecutionContext) =>
  context.switchToHttp().getRequest<{ headers: RequestHeaders }>().headers;

/**
 * Reads the caller from the headers the web BFF sets after it authorizes the
 * account (the shared-secret guard has already admitted the BFF). A missing
 * scope means `owner`: only `all` widens what is visible.
 */
export const readCaller = (
  headers: RequestHeaders,
  names: CallerHeaders,
): { userId: string; scope: 'all' | 'owner' } => {
  const userId = headers[names.user];
  if (
    typeof userId !== 'string' ||
    !userId ||
    userId.length > maxUserIdLength
  ) {
    throw new BadRequestException(`The ${names.user} header is required.`);
  }
  const scope = headers[names.scope] ?? 'owner';
  if (scope === 'all' || scope === 'owner') return { userId, scope };
  throw new BadRequestException(
    `The ${names.scope} header must be "all" or "owner".`,
  );
};

const groupId = /^[A-Za-z0-9_-]{1,200}$/;

/** Reads the ids of account groups. Fewer groups only offer less, so what is no group id is left out. */
export const readGroupIds = (header: string | string[] | null | undefined) =>
  typeof header === 'string'
    ? header
        .split(',')
        .map((id) => id.trim())
        .filter((id) => groupId.test(id))
    : [];

/** Documents the caller headers. `objects` names what the caller sees. */
export const callerHeaderDocs = (names: CallerHeaders, objects: string) => [
  ApiHeader({
    name: names.user,
    required: true,
    description: 'The calling user, set by the trusted web service.',
  }),
  ApiHeader({
    name: names.scope,
    required: false,
    description: `all (administrators) or owner. Without it the caller sees only ${objects} it owns.`,
    schema: { type: 'string', enum: ['all', 'owner'] },
  }),
];
