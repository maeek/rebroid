import {
  externalAdbTcpCheckStatuses,
  externalWirelessPairingStatuses,
  type ExternalWirelessPairingResult,
  type ExternalAdbTcpCheckStatus,
  externalDeviceFailures,
  externalDeviceStates,
  externalDesktopModes,
  externalExtraDisplays,
  type ExternalDesktopMode,
  type ExternalDeviceProfile,
  type ExternalExtraDisplay,
  externalDeviceTransports,
  externalDeviceTrustDurations,
  externalDeviceVerificationProofs,
  type ExternalDeviceTrustDuration,
  type ExternalDeviceTrustPolicy,
  type ExternalDeviceConnection,
  type ExternalDeviceFailure,
  type ExternalDeviceState,
  type ExternalDeviceTransport,
  type ExternalDeviceVerificationProof,
} from '@rebroid/core/android/android-device';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { ExternalAndroidDevice } from './external-android-device.entity';
import { isTrustedExternalDevice } from './external-device-trust';

export class ExternalTcpEndpointDto {
  @ApiProperty({ maxLength: 21 })
  endpoint!: string;
}

export class ExternalDeviceTcpCheckDto {
  @ApiProperty({ enum: externalAdbTcpCheckStatuses })
  status!: ExternalAdbTcpCheckStatus;
}

export class ExternalTcpPolicyDto {
  @ApiProperty({ minimum: 0 })
  revision!: number;

  @ApiProperty({
    type: [String],
    description: 'IPv4 CIDR ranges and individual IPv4 address:port entries.',
  })
  endpoints!: string[];
}

class ExternalDisplaySizeDto {
  @ApiProperty({ type: 'integer', minimum: 1, maximum: 65535 })
  width!: number;
  @ApiProperty({ type: 'integer', minimum: 1, maximum: 65535 })
  height!: number;
}

class ExternalDeviceProfileDto implements ExternalDeviceProfile {
  @ApiProperty({ example: 'samsung' }) manufacturer!: string;
  @ApiProperty({ example: 'SM-S931B' }) model!: string;
  @ApiProperty({ example: '16' }) androidRelease!: string;
  @ApiProperty({ example: '36', description: 'Android API level.' })
  sdk!: string;
  @ApiPropertyOptional({
    example: '80500',
    description: "Samsung's One UI version code.",
  })
  oneUi?: string;
  @ApiPropertyOptional({ enum: externalExtraDisplays })
  extraDisplay?: ExternalExtraDisplay;
}

class ExternalDeviceConnectionDto implements ExternalDeviceConnection {
  @ApiPropertyOptional({ type: ExternalDisplaySizeDto })
  displaySize?: ExternalDisplaySizeDto;
  @ApiPropertyOptional({
    type: ExternalDeviceProfileDto,
    description:
      'What the device reported when it was last verified. Kept while it is disconnected.',
  })
  profile?: ExternalDeviceProfileDto;
  @ApiPropertyOptional({ enum: externalDesktopModes })
  desktopMode?: ExternalDesktopMode;
  @ApiPropertyOptional({
    description: 'The device can show a second display (Android 10 or later).',
  })
  virtualDisplays?: boolean;
  @ApiProperty({ enum: externalDeviceStates })
  state!: ExternalDeviceState;
  @ApiProperty({ enum: externalDeviceFailures, nullable: true })
  failure!: ExternalDeviceFailure | null;
  @ApiProperty({ type: String, nullable: true })
  attemptId!: string | null;
  @ApiProperty({ type: String, nullable: true })
  attachmentId!: string | null;
  @ApiProperty({ type: String, nullable: true })
  observedAt!: string | null;
}

export class ExternalAndroidDeviceDto {
  @ApiProperty({ enum: ['external'] })
  kind!: 'external';
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty()
  name!: string;
  @ApiProperty()
  ownerUserId!: string;
  @ApiProperty({ enum: externalDeviceTransports })
  transport!: ExternalDeviceTransport;
  @ApiProperty({ type: ExternalDeviceConnectionDto })
  connection!: ExternalDeviceConnection;
  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
  @ApiProperty({
    description: 'Whether connecting skips verification for this device.',
  })
  remembered!: boolean;
  @ApiProperty({
    type: String,
    nullable: true,
    format: 'date-time',
    description:
      'When remembered verification ends. Null means it does not expire.',
  })
  rememberedUntil!: string | null;
  @ApiProperty({
    description:
      'Whether workflows may connect this remembered device without a person present.',
  })
  unattendedConnect!: boolean;

  static fromEntity(device: ExternalAndroidDevice): ExternalAndroidDeviceDto {
    const remembered = isTrustedExternalDevice(device);
    return {
      kind: 'external',
      id: device.id,
      name: device.name,
      ownerUserId: device.ownerUserId,
      transport: device.transport,
      connection: device.connection,
      createdAt: device.createdAt.toISOString(),
      remembered,
      rememberedUntil:
        remembered && device.trustExpiresAt
          ? device.trustExpiresAt.toISOString()
          : null,
      unattendedConnect: remembered && device.unattendedConnect,
    };
  }
}

export class RegisterExternalAndroidDeviceDto {
  @ApiProperty()
  name!: string;
  @ApiProperty({ enum: externalDeviceTransports })
  transport!: ExternalDeviceTransport;
  @ApiPropertyOptional({
    description: 'Allowlisted IPv4 address and port for TCP.',
  })
  endpoint?: string;
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Current USB discovery candidate.',
  })
  candidateId?: string;
}

export class VerifyExternalAndroidDeviceDto {
  @ApiProperty({ format: 'uuid' })
  attemptId!: string;
  @ApiProperty({ enum: externalDeviceVerificationProofs })
  proof!: ExternalDeviceVerificationProof;
  @ApiPropertyOptional({ writeOnly: true, pattern: '^[0-9]{6}$' })
  code?: string;
}

export class RememberExternalAndroidDeviceDto {
  @ApiProperty({
    format: 'uuid',
    description: 'The verified attachment whose device is remembered.',
  })
  attachmentId!: string;
  @ApiPropertyOptional({
    description:
      'Also let workflows connect this device without a person present. Owner only.',
  })
  unattendedConnect?: boolean;
}

export class ExternalDeviceTrustPolicyDto implements ExternalDeviceTrustPolicy {
  @ApiProperty({
    description: 'Whether people can choose to skip verification next time.',
  })
  enabled!: boolean;
  @ApiProperty({
    type: 'integer',
    enum: externalDeviceTrustDurations,
    nullable: true,
    description:
      'Days a remembered device skips verification. Null never expires.',
  })
  days!: ExternalDeviceTrustDuration | null;
}

export const externalDeviceAvailabilityStates = [
  'not_configured',
  'feature_disabled',
  'broker_unavailable',
  'available',
] as const;

export class ExternalDeviceAvailabilityDto {
  @ApiProperty()
  enabled!: boolean;
  @ApiProperty({ enum: externalDeviceAvailabilityStates })
  status!: (typeof externalDeviceAvailabilityStates)[number];
  @ApiPropertyOptional({
    enum: ['configured', 'not_configured', 'unavailable'],
  })
  usb?: 'configured' | 'not_configured' | 'unavailable';
  @ApiPropertyOptional({
    description: 'Whether people can choose to skip verification next time.',
  })
  rememberDevices?: boolean;
}

export class ExternalDeviceCandidateDto {
  @ApiProperty({ format: 'uuid' })
  candidateId!: string;
  @ApiProperty()
  label!: string;
  @ApiProperty()
  state!: string;
}

export class ExternalDeviceVerificationInstructionsDto {
  @ApiProperty()
  androidPromptObserved!: boolean;
  @ApiProperty({ type: String, nullable: true })
  challenge!: string | null;
  @ApiProperty({ type: String, nullable: true })
  fingerprint!: string | null;
}

export class ForgottenExternalDeviceDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;
}

export const maxForgottenExternalDeviceTrusts = 500;

export class ForgetExternalDeviceTrustsDto {
  @ApiProperty({
    type: 'array',
    description: 'Devices whose remembered verification to forget.',
    minItems: 1,
    maxItems: maxForgottenExternalDeviceTrusts,
    items: { type: 'string', format: 'uuid' },
  })
  ids!: string[];
}

export class WirelessPairingDto {
  @ApiProperty({ enum: ['qr', 'code'] })
  method!: 'qr' | 'code';
  @ApiProperty({ writeOnly: true })
  password!: string;
  @ApiPropertyOptional({
    description: 'Pairing IP address and port for code pairing.',
  })
  endpoint?: string;
  @ApiPropertyOptional({
    description: 'Random service instance in the QR code.',
  })
  service?: string;
}

export class WirelessPairingResultDto implements ExternalWirelessPairingResult {
  @ApiProperty({ enum: externalWirelessPairingStatuses })
  status!: ExternalWirelessPairingResult['status'];
  @ApiPropertyOptional()
  pairingEndpoint?: string;
  @ApiPropertyOptional()
  connectionEndpoint?: string;
}
