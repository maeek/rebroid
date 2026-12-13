import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, Length, Matches } from 'class-validator';
import {
  egressGatewayProblemCodes,
  egressGatewayStates,
  type EgressGatewayProblemCode,
  type EgressGatewayCandidate,
  type EgressGatewayExitIpTest,
  type EgressGatewayList,
  type EgressGatewayState,
  type EgressGatewaysAvailability,
  type EgressGatewayView,
} from '../contracts/egress-gateways.port';
import {
  containerNamePattern,
  EGRESS_GATEWAY_NAME_MAX_LENGTH,
} from '../utils/egress-gateway-names';

const visibleText = /^\S(?:.*\S)?$/;

export class CreateEgressGatewayDto {
  @ApiProperty({
    minLength: 1,
    maxLength: EGRESS_GATEWAY_NAME_MAX_LENGTH,
    example: 'Sweden VPN',
  })
  @IsString()
  @Length(1, EGRESS_GATEWAY_NAME_MAX_LENGTH)
  @Matches(visibleText, { message: 'name must not start or end with spaces' })
  name!: string;

  @ApiProperty({
    description: 'Name of a running container that is not managed by Rebroid.',
    pattern: containerNamePattern.source,
    example: 'gluetun',
  })
  @IsString()
  @Matches(containerNamePattern)
  containerName!: string;
}

export class UpdateEgressGatewayDto {
  @ApiPropertyOptional({
    minLength: 1,
    maxLength: EGRESS_GATEWAY_NAME_MAX_LENGTH,
    example: 'Stockholm',
  })
  @IsOptional()
  @IsString()
  @Length(1, EGRESS_GATEWAY_NAME_MAX_LENGTH)
  @Matches(visibleText, { message: 'name must not start or end with spaces' })
  name?: string;

  @ApiPropertyOptional({
    description:
      'Move the gateway to another running container that is not managed by Rebroid.',
    pattern: containerNamePattern.source,
    example: 'wireguard',
  })
  @IsOptional()
  @IsString()
  @Matches(containerNamePattern)
  containerName?: string;
}

export class EgressGatewayDto implements EgressGatewayView {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ enum: ['container'] })
  sourceType!: 'container';

  @ApiProperty()
  containerName!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'The container ID last seen for the name.',
  })
  containerId!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      "The VPN container's Compose service, when Compose created it.",
  })
  composeService!: string | null;

  @ApiProperty({ enum: egressGatewayStates })
  state!: EgressGatewayState;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'What is happening and what to do next; null while connected.',
  })
  stateReason!: string | null;

  @ApiProperty({
    enum: egressGatewayProblemCodes,
    nullable: true,
    description:
      "`route-conflict`: Docker cannot attach the egress network to the running VPN container; declare it in the container's compose file.",
  })
  problem!: EgressGatewayProblemCode | null;

  @ApiProperty({ description: 'The Docker network the VPN container joins.' })
  egressNetworkName!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: "The VPN container's address on the egress network.",
  })
  gatewayIp!: string | null;

  @ApiProperty({ type: String, nullable: true })
  lastExitIp!: string | null;

  @ApiProperty({ type: String, nullable: true })
  lastExitCountry!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  lastTestedAt!: string | null;

  @ApiProperty({ minimum: 0 })
  deviceCount!: number;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;
}

export class EgressGatewaysAvailabilityDto implements EgressGatewaysAvailability {
  @ApiProperty()
  available!: boolean;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Why gateways cannot route on this host.',
  })
  reason!: string | null;
}

export class EgressGatewayListDto implements EgressGatewayList {
  @ApiProperty({ type: EgressGatewaysAvailabilityDto })
  availability!: EgressGatewaysAvailabilityDto;

  @ApiProperty({ type: [EgressGatewayDto] })
  gateways!: EgressGatewayDto[];
}

export class EgressGatewayCandidateDto implements EgressGatewayCandidate {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  image!: string;

  @ApiProperty({ example: 'running' })
  state!: string;
}

export class EgressGatewayCandidatesDto {
  @ApiProperty({ type: [EgressGatewayCandidateDto] })
  containers!: EgressGatewayCandidateDto[];
}

export class EgressGatewayExitIpTestDto implements EgressGatewayExitIpTest {
  @ApiProperty({ example: '185.65.134.1' })
  exitIp!: string;

  @ApiProperty({ type: String, nullable: true, example: 'SE' })
  country!: string | null;

  @ApiProperty({ format: 'date-time' })
  testedAt!: string;
}
