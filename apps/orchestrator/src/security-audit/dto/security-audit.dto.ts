import { ApiProperty } from '@nestjs/swagger';
import {
  securityAuditCheckIds,
  securityAuditStatuses,
  type SecurityAuditCheckId,
  type SecurityAuditStatus,
} from '../contracts/security-audit-check';

export class SecurityAuditCheckDto {
  @ApiProperty({ enum: securityAuditCheckIds })
  id!: SecurityAuditCheckId;

  @ApiProperty({ enum: securityAuditStatuses })
  status!: SecurityAuditStatus;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'The raw value the status is based on.',
  })
  observed!: string | null;
}

export class SecurityAuditDto {
  @ApiProperty()
  checkedAt!: string;

  @ApiProperty({ type: [SecurityAuditCheckDto] })
  checks!: SecurityAuditCheckDto[];
}
