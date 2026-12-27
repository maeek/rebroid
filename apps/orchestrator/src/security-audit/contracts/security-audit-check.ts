import type {
  SecurityAuditCheck,
  SecurityAuditStatus,
} from '@rebroid/core/contracts/security-audit';

export type { SecurityAuditCheck, SecurityAuditStatus };
export type SecurityAuditCheckId = SecurityAuditCheck['id'];

export const check = (
  id: SecurityAuditCheckId,
  status: SecurityAuditStatus,
  observed: string | null = null,
): SecurityAuditCheck => ({ id, status, observed });
