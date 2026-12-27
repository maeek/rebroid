import {
  BadRequestException,
  createParamDecorator,
  type ExecutionContext,
} from '@nestjs/common';
import { ApiHeader } from '@nestjs/swagger';
import {
  runtimeFileScopes,
  type RuntimeFileScope,
} from '../utils/runtime-file-path';

const headerName = 'x-rebroid-file-scope';

export const ApiRuntimeFileScope = () =>
  ApiHeader({
    name: headerName,
    required: false,
    description:
      'Where the caller may change files, supplied by the trusted web service.',
    schema: { type: 'string', enum: [...runtimeFileScopes] },
  });

export const RuntimeFileScopeHeader = createParamDecorator(
  (_data: unknown, context: ExecutionContext): RuntimeFileScope => {
    const value = context.switchToHttp().getRequest<{
      headers: Record<string, unknown>;
    }>().headers[headerName];
    // A caller that does not say where the account may write gets the narrowest scope.
    if (value === undefined) return 'shared-storage';
    const scope = runtimeFileScopes.find((candidate) => candidate === value);
    if (!scope) throw new BadRequestException('Invalid runtime file scope.');
    return scope;
  },
);
