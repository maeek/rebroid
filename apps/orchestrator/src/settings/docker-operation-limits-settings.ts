import { dockerOperationLimitsSchema } from '@rebroid/core/contracts/settings-forms';
import type { DockerOperationLimits } from '../docker/contracts/docker-operation-limits';

/** The stored limits, or nothing when one is missing or out of range. */
export const normalizeDockerOperationLimits = (
  value: unknown,
): DockerOperationLimits | undefined =>
  dockerOperationLimitsSchema.strip().safeParse(value).data;
