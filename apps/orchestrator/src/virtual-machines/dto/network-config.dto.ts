import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import {
  editableForwardModes,
  type EditableForwardMode,
  type NetworkBandwidth,
  type NetworkDhcpLease,
  type NetworkRate,
  type NetworkSettings,
} from '../../libvirt/contracts/libvirt-network-config';
import type {
  NetworkConfigResult,
  NetworkConfigView,
} from '../networks/network-config.service';

const ADDRESS = 45;
const NAME = 253;

export class NetworkRateDto {
  @ApiProperty({ description: 'Average rate in KiB/s.' })
  @IsInt()
  average!: number;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Peak rate in KiB/s.',
  })
  @IsOptional()
  @IsInt()
  peak!: number | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Burst size in KiB.',
  })
  @IsOptional()
  @IsInt()
  burst!: number | null;
}

export class NetworkBandwidthDto {
  @ApiProperty({ type: NetworkRateDto, nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => NetworkRateDto)
  inbound!: NetworkRateDto | null;

  @ApiProperty({ type: NetworkRateDto, nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => NetworkRateDto)
  outbound!: NetworkRateDto | null;
}

class NetworkNatPortsDto {
  @ApiProperty() @IsInt() start!: number;
  @ApiProperty() @IsInt() end!: number;
}

class NetworkForwardSettingsDto {
  @ApiProperty({ enum: editableForwardModes })
  @IsIn(editableForwardModes)
  mode!: EditableForwardMode;

  @ApiProperty({ type: String, nullable: true, maxLength: 15 })
  @IsOptional()
  @IsString()
  @MaxLength(15)
  device!: string | null;

  @ApiProperty({ type: String, isArray: true })
  @IsArray()
  @ArrayMaxSize(64)
  @IsString({ each: true })
  @MaxLength(15, { each: true })
  interfaces!: string[];

  @ApiProperty({ type: NetworkNatPortsDto, nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => NetworkNatPortsDto)
  natPorts!: NetworkNatPortsDto | null;
}

class NetworkBridgeSettingsDto {
  @ApiProperty({ type: String, nullable: true, maxLength: 15 })
  @IsOptional()
  @IsString()
  @MaxLength(15)
  name!: string | null;

  @ApiProperty() @IsBoolean() stp!: boolean;

  @ApiProperty({ type: Number, nullable: true })
  @IsOptional()
  @IsInt()
  delay!: number | null;
}

class NetworkDomainSettingsDto {
  @ApiProperty({ type: String, nullable: true, maxLength: NAME })
  @IsOptional()
  @IsString()
  @MaxLength(NAME)
  name!: string | null;

  @ApiProperty() @IsBoolean() localOnly!: boolean;
}

class NetworkDhcpRangeSettingsDto {
  @ApiProperty() @IsString() @MaxLength(ADDRESS) start!: string;
  @ApiProperty() @IsString() @MaxLength(ADDRESS) end!: string;
}

class NetworkDhcpHostDto {
  @ApiProperty({ type: String, nullable: true, maxLength: 17 })
  @IsOptional()
  @IsString()
  @MaxLength(17)
  mac!: string | null;

  @ApiProperty({ type: String, nullable: true, maxLength: NAME })
  @IsOptional()
  @IsString()
  @MaxLength(NAME)
  name!: string | null;

  @ApiProperty() @IsString() @MaxLength(ADDRESS) ip!: string;
}

class NetworkDhcpSettingsDto {
  @ApiProperty({ type: NetworkDhcpRangeSettingsDto, isArray: true })
  @IsArray()
  @ArrayMaxSize(1024)
  @ValidateNested({ each: true })
  @Type(() => NetworkDhcpRangeSettingsDto)
  ranges!: NetworkDhcpRangeSettingsDto[];

  @ApiProperty({ type: NetworkDhcpHostDto, isArray: true })
  @IsArray()
  @ArrayMaxSize(1024)
  @ValidateNested({ each: true })
  @Type(() => NetworkDhcpHostDto)
  hosts!: NetworkDhcpHostDto[];
}

class NetworkIpSettingsDto {
  @ApiProperty({ enum: ['ipv4', 'ipv6'] })
  @IsIn(['ipv4', 'ipv6'])
  family!: 'ipv4' | 'ipv6';

  @ApiProperty() @IsString() @MaxLength(ADDRESS) address!: string;
  @ApiProperty() @IsInt() prefix!: number;

  @ApiProperty({ type: NetworkDhcpSettingsDto, nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => NetworkDhcpSettingsDto)
  dhcp!: NetworkDhcpSettingsDto | null;
}

class NetworkDnsHostDto {
  @ApiProperty() @IsString() @MaxLength(ADDRESS) ip!: string;

  @ApiProperty({ type: String, isArray: true })
  @IsArray()
  @ArrayMaxSize(32)
  @IsString({ each: true })
  @MaxLength(NAME, { each: true })
  hostnames!: string[];
}

class NetworkDnsSettingsDto {
  @ApiProperty() @IsBoolean() enabled!: boolean;

  @ApiProperty({ type: String, isArray: true })
  @IsArray()
  @ArrayMaxSize(16)
  @IsString({ each: true })
  @MaxLength(ADDRESS, { each: true })
  forwarders!: string[];

  @ApiProperty({ type: NetworkDnsHostDto, isArray: true })
  @IsArray()
  @ArrayMaxSize(1024)
  @ValidateNested({ each: true })
  @Type(() => NetworkDnsHostDto)
  hosts!: NetworkDnsHostDto[];
}

class NetworkPortGroupDto {
  @ApiProperty() @IsString() @MaxLength(63) name!: string;
  @ApiProperty() @IsBoolean() isDefault!: boolean;

  @ApiProperty({ type: Number, nullable: true })
  @IsOptional()
  @IsInt()
  vlanTag!: number | null;

  @ApiProperty({ type: NetworkBandwidthDto, nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => NetworkBandwidthDto)
  bandwidth!: NetworkBandwidthDto | null;
}

export class NetworkSettingsDto {
  @ApiProperty({ type: NetworkForwardSettingsDto })
  @ValidateNested()
  @Type(() => NetworkForwardSettingsDto)
  forward!: NetworkForwardSettingsDto;

  @ApiProperty({ type: NetworkBridgeSettingsDto })
  @ValidateNested()
  @Type(() => NetworkBridgeSettingsDto)
  bridge!: NetworkBridgeSettingsDto;

  @ApiProperty({ type: Number, nullable: true })
  @IsOptional()
  @IsInt()
  mtu!: number | null;

  @ApiProperty({ type: NetworkDomainSettingsDto })
  @ValidateNested()
  @Type(() => NetworkDomainSettingsDto)
  domain!: NetworkDomainSettingsDto;

  @ApiProperty({ type: NetworkIpSettingsDto, isArray: true })
  @IsArray()
  @ArrayMaxSize(16)
  @ValidateNested({ each: true })
  @Type(() => NetworkIpSettingsDto)
  ips!: NetworkIpSettingsDto[];

  @ApiProperty({ type: NetworkDnsSettingsDto })
  @ValidateNested()
  @Type(() => NetworkDnsSettingsDto)
  dns!: NetworkDnsSettingsDto;

  @ApiProperty({ type: NetworkPortGroupDto, isArray: true })
  @IsArray()
  @ArrayMaxSize(256)
  @ValidateNested({ each: true })
  @Type(() => NetworkPortGroupDto)
  portGroups!: NetworkPortGroupDto[];

  @ApiProperty({ type: NetworkBandwidthDto })
  @ValidateNested()
  @Type(() => NetworkBandwidthDto)
  bandwidth!: NetworkBandwidthDto;
}

export class NetworkConfigDto {
  @ApiProperty({
    description: 'A hash of the stored XML. Send it back with a change.',
  })
  revision!: string;
  @ApiProperty() name!: string;
  @ApiProperty() active!: boolean;
  @ApiProperty({ description: 'The stored XML.' }) xml!: string;

  @ApiProperty({
    type: NetworkSettingsDto,
    nullable: true,
    description:
      'The structured settings; null when the XML uses something only the XML editor changes.',
  })
  settings!: NetworkSettingsDto | null;

  @ApiProperty({
    description:
      'The running network uses another configuration than the stored one until it restarts.',
  })
  restartPending!: boolean;
}

export class UpdateNetworkConfigDto {
  @ApiProperty({ maxLength: 64 })
  @IsString()
  @MaxLength(64)
  expectedRevision!: string;

  @ApiPropertyOptional({ type: NetworkSettingsDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => NetworkSettingsDto)
  settings?: NetworkSettingsDto;

  @ApiPropertyOptional({
    maxLength: 1_048_576,
    description: 'Replaces the stored XML. Exclusive with `settings`.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(1_048_576)
  xml?: string;
}

export class NetworkConfigUpdateResponseDto {
  @ApiProperty({ type: NetworkConfigDto }) config!: NetworkConfigDto;

  @ApiProperty({
    enum: ['applied', 'restart', 'inactive'],
    description:
      '`applied`: the running network took the change; `restart`: it applies when the network restarts; `inactive`: the network is not running.',
  })
  live!: NetworkConfigResult['live'];
}

export class NetworkDhcpLeaseDto {
  @ApiProperty() interfaceName!: string;
  @ApiProperty({ enum: ['ipv4', 'ipv6'] }) family!: 'ipv4' | 'ipv6';
  @ApiProperty() ip!: string;
  @ApiProperty() prefix!: number;
  @ApiProperty({ type: String, nullable: true }) mac!: string | null;
  @ApiProperty({ type: String, nullable: true }) hostname!: string | null;
  @ApiProperty({ type: String, nullable: true }) clientId!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' })
  expiresAt!: string | null;
}

export class NetworkDhcpLeaseListDto {
  @ApiProperty({ type: NetworkDhcpLeaseDto, isArray: true })
  leases!: NetworkDhcpLeaseDto[];
}

const rateOf = (rate: NetworkRate | null | undefined): NetworkRate | null =>
  rate
    ? {
        average: rate.average,
        peak: rate.peak ?? null,
        burst: rate.burst ?? null,
      }
    : null;

const bandwidthOf = (
  bandwidth: NetworkBandwidth | null | undefined,
): NetworkBandwidth => ({
  inbound: rateOf(bandwidth?.inbound),
  outbound: rateOf(bandwidth?.outbound),
});

/** The settings of a request, with absent optional values as null. */
export const networkSettingsOf = (
  dto: NetworkSettingsDto,
): NetworkSettings => ({
  forward: {
    mode: dto.forward.mode,
    device: dto.forward.device?.trim() || null,
    interfaces: dto.forward.interfaces.map((dev) => dev.trim()),
    natPorts: dto.forward.natPorts
      ? { start: dto.forward.natPorts.start, end: dto.forward.natPorts.end }
      : null,
  },
  bridge: {
    name: dto.bridge.name?.trim() || null,
    stp: dto.bridge.stp,
    delay: dto.bridge.delay ?? null,
  },
  mtu: dto.mtu ?? null,
  domain: {
    name: dto.domain.name?.trim() || null,
    localOnly: dto.domain.localOnly,
  },
  ips: dto.ips.map((ip) => ({
    family: ip.family,
    address: ip.address.trim(),
    prefix: ip.prefix,
    dhcp: ip.dhcp
      ? {
          ranges: ip.dhcp.ranges.map((range) => ({
            start: range.start.trim(),
            end: range.end.trim(),
          })),
          hosts: ip.dhcp.hosts.map((host) => ({
            mac: host.mac?.trim().toLowerCase() || null,
            name: host.name?.trim() || null,
            ip: host.ip.trim(),
          })),
        }
      : null,
  })),
  dns: {
    enabled: dto.dns.enabled,
    forwarders: dto.dns.forwarders.map((addr) => addr.trim()),
    hosts: dto.dns.hosts.map((host) => ({
      ip: host.ip.trim(),
      hostnames: host.hostnames.map((name) => name.trim()),
    })),
  },
  portGroups: dto.portGroups.map((group) => ({
    name: group.name.trim(),
    isDefault: group.isDefault,
    vlanTag: group.vlanTag ?? null,
    bandwidth: group.bandwidth ? bandwidthOf(group.bandwidth) : null,
  })),
  bandwidth: bandwidthOf(dto.bandwidth),
});

export const networkConfigDto = (
  view: NetworkConfigView,
): NetworkConfigDto => ({
  ...view,
});

export const networkDhcpLeaseDto = (
  lease: NetworkDhcpLease,
): NetworkDhcpLeaseDto => ({ ...lease });
