import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsOptional,
  IsString,
  Length,
  Matches,
} from 'class-validator';
import {
  egressGatewayProblemCodes,
  type EgressGatewayAttachPlan,
  type EgressGatewayAttachResult,
  type EgressGatewayComposeNetwork,
  type EgressGatewayDependentContainer,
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

  @ApiPropertyOptional({
    description:
      'Re-attach the VPN container by itself when it is recreated or restarted without the egress network, first without a restart and, only if that does not work, by restarting it and the containers that share its network. Applies from the next recreate or restart: turning it on attaches nothing now.',
  })
  @IsOptional()
  @IsBoolean()
  keepAttached?: boolean;
}

export class AttachEgressGatewayDto {
  @ApiPropertyOptional({
    description:
      'Stop and start the VPN container to attach the network, and restart the containers that share its network, instead of adjusting its tunnel routes for a moment.',
  })
  @IsOptional()
  @IsBoolean()
  restart?: boolean;

  @ApiPropertyOptional({
    description:
      'Also set whether Rebroid re-attaches the VPN container by itself when it is recreated or restarted without the egress network. Stored only once the attach worked.',
  })
  @IsOptional()
  @IsBoolean()
  keepAttached?: boolean;
}

export class RebuildEgressGatewayDto {
  @ApiPropertyOptional({
    description:
      'Let Rebroid stop and start the VPN container, and restart the containers that share its network, when its tunnel refuses the egress network.',
  })
  @IsOptional()
  @IsBoolean()
  allowRestart?: boolean;
}

export class EgressGatewayComposeNetworkDto implements EgressGatewayComposeNetwork {
  @ApiProperty({ example: 'network0' })
  name!: string;

  @ApiProperty({
    description:
      "Not part of the container's Compose project, so the compose file declares it as external.",
  })
  external!: boolean;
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

  @ApiProperty({
    type: [EgressGatewayComposeNetworkDto],
    description:
      "The VPN container's other networks as its compose file names them; empty until the container is found.",
  })
  composeNetworks!: EgressGatewayComposeNetworkDto[];

  @ApiProperty({
    description:
      'Rebroid re-attaches the VPN container by itself when it is recreated or restarted without the egress network.',
  })
  keepAttached!: boolean;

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
      '`route-conflict`: Docker cannot attach the egress network to the running VPN container while its tunnel is up; use attach. `routes-not-restored`: Rebroid could not put back the tunnel routes it moved aside; restart the container.',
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

export class EgressGatewayDependentContainerDto implements EgressGatewayDependentContainer {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 'transmission' })
  name!: string;

  @ApiProperty()
  running!: boolean;
}

export class EgressGatewayAttachPlanDto implements EgressGatewayAttachPlan {
  @ApiProperty()
  containerName!: string;

  @ApiProperty({ description: 'False when no container has the name.' })
  containerFound!: boolean;

  @ApiProperty()
  containerRunning!: boolean;

  @ApiProperty({
    description: 'Whether the VPN container is on the egress network now.',
  })
  attached!: boolean;

  @ApiProperty({
    description:
      'Whether the running VPN container is not attached because its tunnel routes made Docker refuse the network.',
  })
  routeConflict!: boolean;

  @ApiProperty({
    type: [EgressGatewayDependentContainerDto],
    description:
      "Containers that share the VPN container's network namespace; running ones are restarted after it.",
  })
  dependents!: EgressGatewayDependentContainerDto[];

  @ApiProperty()
  egressNetworkName!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Why a rebuild recreates the egress network; null when it is fine or missing.',
  })
  networkProblem!: string | null;
}

export class EgressGatewayNotRestartedDto {
  @ApiProperty()
  name!: string;

  @ApiProperty()
  reason!: string;
}

export class EgressGatewayAttachResultDto implements EgressGatewayAttachResult {
  @ApiProperty({ type: EgressGatewayDto })
  gateway!: EgressGatewayDto;

  @ApiProperty({
    enum: ['none', 'route-split', 'restart'],
    description:
      '`none`: attached already; `route-split`: attached without a restart; `restart`: the container was restarted.',
  })
  method!: 'none' | 'route-split' | 'restart';

  @ApiProperty({
    type: [String],
    description:
      "Containers sharing the VPN container's network that Rebroid restarted.",
  })
  restarted!: string[];

  @ApiProperty({ type: [EgressGatewayNotRestartedDto] })
  notRestarted!: EgressGatewayNotRestartedDto[];
}
