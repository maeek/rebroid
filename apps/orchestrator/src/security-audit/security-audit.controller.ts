import {
  securityAuditSchema,
  type SecurityAudit,
} from '@rebroid/core/contracts/security-audit';
import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { SecurityAuditService } from './security-audit.service';

@ApiTags('platform-security-audit')
@Controller('platform/security-audit')
export class SecurityAuditController {
  constructor(private readonly audit: SecurityAuditService) {}

  @Get()
  @ApiOkResponse({ standardSchema: securityAuditSchema })
  run(): Promise<SecurityAudit> {
    return this.audit.run();
  }
}
