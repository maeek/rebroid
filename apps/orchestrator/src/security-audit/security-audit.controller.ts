import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { SecurityAuditDto } from './dto/security-audit.dto';
import { SecurityAuditService } from './security-audit.service';

@ApiTags('platform-security-audit')
@Controller('platform/security-audit')
export class SecurityAuditController {
  constructor(private readonly audit: SecurityAuditService) {}

  @Get()
  @ApiOkResponse({ type: SecurityAuditDto })
  run(): Promise<SecurityAuditDto> {
    return this.audit.run();
  }
}
