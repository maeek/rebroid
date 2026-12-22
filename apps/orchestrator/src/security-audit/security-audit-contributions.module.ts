import { Module } from '@nestjs/common';
import {
  SECURITY_AUDIT_CONTRIBUTIONS,
  type SecurityAuditContribution,
} from './contracts/security-audit-contribution.port';

/** Import this from a domain module to add its checks to the security audit. */
@Module({
  providers: [
    {
      provide: SECURITY_AUDIT_CONTRIBUTIONS,
      useFactory: (): SecurityAuditContribution[] => [],
    },
  ],
  exports: [SECURITY_AUDIT_CONTRIBUTIONS],
})
export class SecurityAuditContributionsModule {}
