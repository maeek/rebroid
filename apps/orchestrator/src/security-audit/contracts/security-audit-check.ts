import {
  securityCheckIds,
  type SecurityCheckId,
} from '@rebroid/core/capabilities/index';

/**
 * `attention`: a known weakness is present. `review`: depends on the deployment and cannot be
 * verified here. `in_place`: the measure was detected. `unknown`: the value could not be read.
 * No status claims that a deployment is secure.
 */
export const securityAuditStatuses = [
  'attention',
  'review',
  'in_place',
  'unknown',
] as const;
export type SecurityAuditStatus = (typeof securityAuditStatuses)[number];

export { securityCheckIds as securityAuditCheckIds };
export type SecurityAuditCheckId = SecurityCheckId;

export interface SecurityAuditCheck {
  id: SecurityAuditCheckId;
  status: SecurityAuditStatus;
  /** The raw value the status is based on, such as a profile name or a sysctl value. */
  observed: string | null;
}

export const check = (
  id: SecurityAuditCheckId,
  status: SecurityAuditStatus,
  observed: string | null = null,
): SecurityAuditCheck => ({ id, status, observed });
