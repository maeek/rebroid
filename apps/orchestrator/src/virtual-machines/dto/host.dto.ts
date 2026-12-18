import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';
import type {
  HostSummary,
  RemoteHostDetails,
} from '../../libvirt/contracts/libvirt-host';
import type { RemoteHostPublicKey } from '../../libvirt/contracts/remote-host';

const hostStates = [
  'disabled',
  'connecting',
  'connected',
  'unreachable',
  'unsupported',
  'host-key-changed',
] as const;
const fingerprintPattern = /^SHA256:[A-Za-z0-9+/]{43}$/;
const addressPattern = /^[A-Za-z0-9._:%-]+$/;
const userPattern = /^[A-Za-z0-9._][A-Za-z0-9._-]*$/;

export class HostReasonDto {
  @ApiProperty({ example: 'connection-refused' })
  code!: string;

  @ApiProperty()
  message!: string;
}

export class HostInfoDto {
  @ApiProperty() hostname!: string;
  @ApiProperty({ example: '10.2.0' }) libvirtVersion!: string;
  @ApiProperty({ example: '8.2.0' }) qemuVersion!: string;
  @ApiProperty() kvm!: boolean;
}

export class HostStateDto {
  @ApiProperty({ enum: hostStates })
  state!: (typeof hostStates)[number];

  @ApiPropertyOptional({ format: 'date-time' })
  since?: string;

  @ApiPropertyOptional({ type: HostReasonDto })
  reason?: HostReasonDto;

  @ApiPropertyOptional({ type: HostInfoDto })
  info?: HostInfoDto;
}

class RemoteHostDetailsDto {
  @ApiProperty() address!: string;
  @ApiProperty() port!: number;
  @ApiProperty() username!: string;
  @ApiProperty() enabled!: boolean;
  @ApiProperty() poolSize!: number;

  @ApiProperty({ type: String, nullable: true })
  pinnedFingerprint!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'The key the host presents while its state is host-key-changed.',
  })
  presentedFingerprint!: string | null;

  @ApiProperty({
    description:
      'True once the host has connected with its key. The key is then never returned again; generate a new one instead.',
  })
  keyAuthorized!: boolean;
}

export class HostDto {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ enum: ['local', 'ssh'] }) kind!: 'local' | 'ssh';
  @ApiProperty({ type: HostStateDto }) state!: HostStateDto;

  @ApiPropertyOptional({ type: RemoteHostDetailsDto })
  remote?: RemoteHostDetails;
}

export class HostPublicKeyDto implements RemoteHostPublicKey {
  @ApiProperty({ example: 'ssh-ed25519 AAAA...' })
  publicKey!: string;

  @ApiProperty({
    description:
      'A suggested authorized_keys line: restrict,port-forwarding, an optional from= list and the forced virt-ssh-helper command.',
  })
  authorizedKey!: string;

  @ApiProperty({
    description:
      'Optional hardening: a suggested sshd_config Match block for the host’s SSH user. It closes reverse forwards, X11 and the tty. Local TCP forwarding stays open, because OpenSSH refuses the Unix-socket channels consoles use when it is closed.',
  })
  suggestedSshdConfig!: string;

  @ApiProperty({
    description:
      'True for a re-keyed key that has not connected yet; the old key stays in use until it does.',
  })
  pending!: boolean;
}

export class CreatedHostDto extends HostDto implements RemoteHostPublicKey {
  @ApiProperty() publicKey!: string;
  @ApiProperty() authorizedKey!: string;
  @ApiProperty() suggestedSshdConfig!: string;
  @ApiProperty() pending!: boolean;
}

export class PublicKeyQueryDto {
  @ApiPropertyOptional({
    description:
      'Comma-separated addresses for from= in the suggested line. Never detected.',
    example: '192.0.2.10,198.51.100.0/24',
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string'
      ? value.split(',').map((part) => part.trim())
      : value,
  )
  @IsArray()
  @ArrayMaxSize(32)
  @Matches(/^[A-Za-z0-9.:*?/!_-]+$/, { each: true })
  from?: string[];
}

export class CreateRemoteHostDto {
  @ApiProperty({ minLength: 1, maxLength: 80 })
  @IsString()
  @Length(1, 80)
  @Matches(/^\S(?:.*\S)?$/, {
    message: 'name must not start or end with spaces',
  })
  name!: string;

  @ApiProperty({ example: 'kvm1.example.com' })
  @IsString()
  @Length(1, 253)
  @Matches(addressPattern)
  address!: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 65535, default: 22 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(65_535)
  port?: number;

  @ApiProperty({ example: 'root' })
  @IsString()
  @Length(1, 64)
  @Matches(userPattern)
  username!: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @ApiPropertyOptional({ minimum: 1, maximum: 4, default: 3 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(4)
  poolSize?: number;

  @ApiPropertyOptional({
    description:
      'The host key fingerprint, when known. Without it the first connect pins the key the host presents.',
    example: 'SHA256:...',
  })
  @IsOptional()
  @Matches(fingerprintPattern)
  hostKeyFingerprint?: string;
}

export class UpdateRemoteHostDto {
  @ApiPropertyOptional({ minLength: 1, maxLength: 80 })
  @IsOptional()
  @IsString()
  @Length(1, 80)
  @Matches(/^\S(?:.*\S)?$/, {
    message: 'name must not start or end with spaces',
  })
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 253)
  @Matches(addressPattern)
  address?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 65535 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(65_535)
  port?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 64)
  @Matches(userPattern)
  username?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @ApiPropertyOptional({ minimum: 1, maximum: 4 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(4)
  poolSize?: number;

  @ApiPropertyOptional({ description: 'Pins this host key fingerprint.' })
  @IsOptional()
  @Matches(fingerprintPattern)
  hostKeyFingerprint?: string;
}

export class AcceptHostKeyDto {
  @ApiProperty({
    description: 'The fingerprint the admin confirmed.',
    example: 'SHA256:...',
  })
  @IsString()
  @Matches(fingerprintPattern)
  fingerprint!: string;
}

/** The wire form of a host: dates as ISO strings. */
export const hostDto = (host: HostSummary): HostDto => {
  const { state } = host;
  const wire: HostStateDto =
    state.state === 'disabled'
      ? { state: 'disabled' }
      : {
          state: state.state,
          since: state.since.toISOString(),
          ...(state.state === 'connected'
            ? { info: state.info }
            : state.reason && { reason: state.reason }),
        };
  return {
    id: host.id,
    name: host.name,
    kind: host.kind,
    state: wire,
    ...(host.remote && { remote: host.remote }),
  };
};
