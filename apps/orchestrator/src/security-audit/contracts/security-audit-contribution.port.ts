import type { FeatureFlagKey } from '../../feature-flags/feature-flag.registry';
import type { SecurityAuditCheck } from './security-audit-check';

/** A list the owning modules add themselves to from a provider constructor. */
export const SECURITY_AUDIT_CONTRIBUTIONS = Symbol(
  'SECURITY_AUDIT_CONTRIBUTIONS',
);

export interface SecurityAuditContribution {
  /** The checks are left out of the report while this is not effective. */
  readonly feature: FeatureFlagKey;
  /** Must not throw for an unreachable backend: answer `unknown`. */
  checks(): SecurityAuditCheck[] | Promise<SecurityAuditCheck[]>;
}
