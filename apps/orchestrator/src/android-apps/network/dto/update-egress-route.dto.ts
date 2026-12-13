import { ApiProperty } from '@nestjs/swagger';
import { IsString, Length, ValidateIf } from 'class-validator';
import {
  AndroidEgressRoute,
  AndroidNetworkPolicyResult,
  type AndroidApplication,
} from '../../android-application.entity';

export class UpdateEgressRouteDto {
  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'The egress gateway to route the device through, or null for Direct.',
  })
  @ValidateIf((_dto, value) => value !== null)
  @IsString()
  @Length(1, 64)
  gatewayId!: string | null;
}

export class DeviceEgressRouteDto {
  @ApiProperty({
    type: () => AndroidEgressRoute,
    nullable: true,
    description: 'The route now in effect. Null is Direct.',
  })
  egressRoute!: AndroidEgressRoute | null;

  @ApiProperty({ type: () => AndroidNetworkPolicyResult, nullable: true })
  networkPolicy!: AndroidNetworkPolicyResult | null;

  static fromEntity(app: AndroidApplication): DeviceEgressRouteDto {
    return {
      egressRoute: app.egressRoute ?? null,
      networkPolicy: app.networkPolicyResult,
    };
  }
}
