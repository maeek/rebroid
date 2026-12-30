import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import {
  jobStarterHeader,
  jobStarterSchema,
} from '@rebroid/core/contracts/jobs';
import { requestHeaders } from '../common/caller-headers';

/** The account that starts a job, as web names it, or nothing when it does not. */
export const JobStarter = createParamDecorator(
  (_: unknown, context: ExecutionContext): string | undefined =>
    jobStarterSchema.parse(requestHeaders(context)[jobStarterHeader]),
);
