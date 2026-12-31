import { type SecurityAudit } from '@rebroid/core/contracts/security-audit';
import { Controller, Get } from '@nestjs/common';
import { SecurityAuditService } from './security-audit.service';

@Controller('platform/security-audit')
export class SecurityAuditController {
  constructor(private readonly audit: SecurityAuditService) {}

  @Get()
  run(): Promise<SecurityAudit> {
    return this.audit.run();
  }
}
