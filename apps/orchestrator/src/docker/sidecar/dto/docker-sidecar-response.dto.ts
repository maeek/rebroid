import { ApiProperty } from '@nestjs/swagger';
import {
  displaySessionStatuses,
  type DisplaySessionStatus,
} from '@rebroid/core/android/display-session-status';

export class DockerSidecarAdminSessionDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ type: String, nullable: true })
  applicationId!: string | null;

  @ApiProperty({ type: String, nullable: true })
  ownerUserId!: string | null;

  @ApiProperty({ enum: displaySessionStatuses })
  status!: DisplaySessionStatus;

  @ApiProperty()
  createdAt!: string;

  @ApiProperty()
  lastActivityAt!: string;

  @ApiProperty()
  expiresAt!: string;

  @ApiProperty({ type: [String] })
  capabilities!: string[];
}

export class DockerSidecarLogTailDto {
  @ApiProperty()
  output!: string;

  @ApiProperty()
  lineLimit!: number;

  @ApiProperty()
  truncated!: boolean;
}
