import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  externalAdbTcpCheckStatuses,
  externalWirelessPairingStatuses,
  type ExternalWirelessPairingResult,
  type ExternalAdbTcpCheckStatus,
  externalDeviceFailures,
  externalDeviceStates,
  type ExternalDeviceConnection,
  type ExternalDeviceFailure,
  type ExternalDeviceState,
} from "@rebroid/android-application-core/android-device";

export class ExternalAdbTcpCheckDto {
  @ApiProperty({ enum: externalAdbTcpCheckStatuses })
  status!: ExternalAdbTcpCheckStatus;
}

class ExternalDisplaySizeDto {
  @ApiProperty({ type: "integer", minimum: 1, maximum: 65535 })
  width!: number;
  @ApiProperty({ type: "integer", minimum: 1, maximum: 65535 })
  height!: number;
}

export class ExternalAdbConnectionDto implements ExternalDeviceConnection {
  @ApiPropertyOptional({ type: ExternalDisplaySizeDto })
  displaySize?: ExternalDisplaySizeDto;
  @ApiProperty({ enum: externalDeviceStates })
  state!: ExternalDeviceState;
  @ApiProperty({ enum: externalDeviceFailures, nullable: true })
  failure!: ExternalDeviceFailure | null;
  @ApiProperty({ type: String, nullable: true })
  attemptId!: string | null;
  @ApiProperty({ type: String, nullable: true })
  attachmentId!: string | null;
  @ApiProperty({ type: String, nullable: true, format: "date-time" })
  observedAt!: string | null;
}

export class ExternalAdbCandidateDto {
  @ApiProperty({ format: "uuid" })
  candidateId!: string;
  @ApiProperty()
  label!: string;
  @ApiProperty()
  state!: string;
}

export class ExternalAdbSelectorDto {
  @ApiProperty()
  selector!: string;
}

export class ExternalAdbInstructionsDto {
  @ApiProperty()
  androidPromptObserved!: boolean;
  @ApiProperty({ type: String, nullable: true })
  challenge!: string | null;
  @ApiProperty({ type: String, nullable: true })
  fingerprint!: string | null;
}

export class ExternalAdbTrustDto {
  @ApiProperty({ pattern: "^[a-f0-9]{64}$" })
  digest!: string;
}

export class ExternalAdbUntrustDto {
  @ApiProperty()
  removed!: boolean;
}

export class ExternalAdbDetachedDto {
  @ApiProperty()
  detached!: boolean;
}

export class WirelessPairingDto {
  @ApiProperty({ enum: ["qr", "code"] })
  method!: "qr" | "code";
  @ApiProperty({ writeOnly: true })
  password!: string;
  @ApiPropertyOptional({
    description: "Pairing IP address and port for code pairing.",
  })
  endpoint?: string;
  @ApiPropertyOptional({
    description: "Random service instance in the QR code.",
  })
  service?: string;
}

export class WirelessPairingResultDto implements ExternalWirelessPairingResult {
  @ApiProperty({ enum: externalWirelessPairingStatuses })
  status!: ExternalWirelessPairingResult["status"];
  @ApiPropertyOptional()
  pairingEndpoint?: string;
  @ApiPropertyOptional()
  connectionEndpoint?: string;
}
