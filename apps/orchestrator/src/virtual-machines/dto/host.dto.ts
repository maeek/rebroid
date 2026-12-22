import {
  applyDecorators,
  Injectable,
  type ArgumentMetadata,
  type PipeTransform,
} from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  Equals,
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
  ValidateBy,
  ValidateIf,
} from 'class-validator';
import { HttpValidationPipe } from '../../common/http-validation.pipe';
import type { HostEnrolment } from '../../libvirt/contracts/libvirt-hosts.port';
import {
  authorizedKeyAddressPattern,
  hostKeyFingerprintPattern,
  sshUserPattern,
  type SshHostPublicKey,
} from '../../libvirt/contracts/ssh-host';
import type {
  HostKind,
  HostOpenEnrolment,
  HostSshSummary,
  HostState,
  HostSummary,
} from '@rebroid/libvirt-adapter/contracts';

export const hostKinds = [
  'local',
  'agent',
  'ssh',
] as const satisfies readonly HostKind[];

export const hostStates = [
  'disabled',
  'not-enrolled',
  'connecting',
  'connected',
  'unreachable',
  'unsupported',
  'host-key-changed',
] as const satisfies readonly HostState['state'][];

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
  state!: HostState['state'];

  @ApiPropertyOptional({ format: 'date-time' })
  since?: string;

  @ApiPropertyOptional({ type: HostReasonDto })
  reason?: HostReasonDto;

  @ApiPropertyOptional({ type: HostInfoDto })
  info?: HostInfoDto;
}

class HostAgentDuplicateDto {
  @ApiProperty({ type: String, format: 'date-time' }) at!: string;
  @ApiProperty() address!: string;
}

class HostAgentDto {
  @ApiProperty() version!: string;

  @ApiProperty({
    description: 'Where the connection of the agent comes from.',
  })
  address!: string;

  @ApiProperty({
    type: HostAgentDuplicateDto,
    nullable: true,
    description: 'The last other agent refused because this one is connected.',
  })
  duplicate!: HostAgentDuplicateDto | null;
}

const enrolmentRefusals = [
  'incompatible',
  'not-ready',
  'other-host',
] as const satisfies readonly NonNullable<
  HostOpenEnrolment['refusal']
>['reason'][];

class HostEnrolmentRefusalDto {
  @ApiProperty({
    enum: enrolmentRefusals,
    description:
      'incompatible: it speaks a protocol this version does not. not-ready: it did not reach libvirt. other-host: it runs on another machine than the SSH host.',
  })
  reason!: (typeof enrolmentRefusals)[number];

  @ApiProperty({ type: String, format: 'date-time' }) at!: string;
  @ApiProperty() address!: string;
}

class HostOpenEnrolmentDto {
  @ApiProperty({
    type: HostEnrolmentRefusalDto,
    nullable: true,
    description:
      'The last agent that used the command and did not get the host.',
  })
  refusal!: HostEnrolmentRefusalDto | null;
}

class HostSshDto implements HostSshSummary {
  @ApiProperty() address!: string;
  @ApiProperty() port!: number;
  @ApiProperty() username!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Null until the first connect pins the key of the host.',
  })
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
  @ApiProperty({ enum: hostKinds }) kind!: HostKind;
  @ApiProperty() enabled!: boolean;

  @ApiProperty({
    type: HostAgentDto,
    nullable: true,
    description:
      'Null while no agent is connected, and always for a host of another kind.',
  })
  agent!: HostAgentDto | null;

  @ApiProperty({
    type: HostOpenEnrolmentDto,
    nullable: true,
    description:
      'Set while no agent has taken the host over with its newest enrolment command.',
  })
  openEnrolment!: HostOpenEnrolmentDto | null;

  @ApiProperty({
    type: HostSshDto,
    nullable: true,
    description: 'Null for a host of another kind.',
  })
  ssh!: HostSshDto | null;

  @ApiProperty({ type: HostStateDto }) state!: HostStateDto;
}

/** Unlike `IsOptional`, does not take null: it would clear the field. */
const MayBeAbsent = () =>
  ValidateIf((_, value: unknown) => value !== undefined);

const IsHostName = () =>
  applyDecorators(
    IsString(),
    Length(1, 80),
    Matches(/^\S(?:.*\S)?$/, {
      message: 'name must not start or end with spaces',
    }),
  );

/** A host name, an IPv4 address or an IPv6 address in brackets, without a port. */
const reachableHost = /^(?:[a-z\d](?:[a-z\d._-]*[a-z\d])?|\[[\da-f:.]+\])$/i;

const isAgentAddress = (value: unknown): boolean => {
  if (typeof value !== 'string' || !URL.canParse(`tcp://${value}`)) {
    return false;
  }
  const { hostname, port } = new URL(`tcp://${value}`);
  return (
    reachableHost.test(hostname) &&
    port !== '0' &&
    // The URL parser drops or rewrites what does not belong to an address.
    value.toLowerCase() === `${hostname}${port && `:${port}`}`.toLowerCase()
  );
};

const IsAgentAddress = () =>
  applyDecorators(
    ApiProperty({
      minLength: 1,
      maxLength: 255,
      example: 'rebroid.example.com',
      description:
        'Where the agent reaches Rebroid: a host name, IPv4 address or bracketed IPv6 address, with an optional port. Without one it gets the port of the agent listener.',
    }),
    Length(1, 255),
    ValidateBy({
      name: 'isAgentAddress',
      validator: {
        validate: isAgentAddress,
        defaultMessage: () =>
          'address must be a host name or IP address with an optional port',
      },
    }),
  );

const IsSshAddress = () =>
  applyDecorators(IsString(), Length(1, 253), Matches(/^[A-Za-z0-9._:%-]+$/));

const IsSshPort = () => applyDecorators(IsInt(), Min(1), Max(65_535));

const IsSshUser = () =>
  applyDecorators(IsString(), Length(1, 64), Matches(sshUserPattern));

const IsHostKeyFingerprint = () => Matches(hostKeyFingerprintPattern);

export class CreateAgentHostDto {
  @ApiProperty({ enum: ['agent'] })
  @Equals('agent')
  kind!: 'agent';

  @ApiProperty({ minLength: 1, maxLength: 80 })
  @IsHostName()
  name!: string;

  @IsAgentAddress()
  address!: string;
}

export class CreateSshHostDto {
  @ApiProperty({ enum: ['ssh'] })
  @Equals('ssh')
  kind!: 'ssh';

  @ApiProperty({ minLength: 1, maxLength: 80 })
  @IsHostName()
  name!: string;

  @ApiProperty({
    example: 'kvm1.example.com',
    description: 'Where Rebroid reaches the host.',
  })
  @IsSshAddress()
  address!: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 65535, default: 22 })
  @IsOptional()
  @IsSshPort()
  port?: number;

  @ApiProperty({ example: 'root' })
  @IsSshUser()
  username!: string;

  @ApiPropertyOptional({
    description:
      'The host key fingerprint, when known. Without it the first connect pins the key the host presents.',
    example: 'SHA256:...',
  })
  @IsOptional()
  @IsHostKeyFingerprint()
  hostKeyFingerprint?: string;
}

const createHostPipe = (
  expectedType: typeof CreateAgentHostDto | typeof CreateSshHostDto,
) =>
  new HttpValidationPipe({
    expectedType,
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  });

/** Validates the body of a new host as what its `kind` says. */
@Injectable()
export class CreateHostPipe implements PipeTransform {
  private readonly pipes = {
    agent: createHostPipe(CreateAgentHostDto),
    ssh: createHostPipe(CreateSshHostDto),
  };

  transform(value: unknown, metadata: ArgumentMetadata) {
    const kind = (value as { kind?: unknown } | null)?.kind;
    return this.pipes[kind === 'ssh' ? 'ssh' : 'agent'].transform(
      value,
      metadata,
    );
  }
}

export class EnrolHostDto {
  @IsAgentAddress()
  address!: string;
}

/** At least one field. Everything but the name and enabled belongs to an SSH host. */
export class UpdateHostDto {
  @ApiPropertyOptional({ minLength: 1, maxLength: 80 })
  @MayBeAbsent()
  @IsHostName()
  name?: string;

  @ApiPropertyOptional()
  @MayBeAbsent()
  @IsBoolean()
  enabled?: boolean;

  @ApiPropertyOptional({ description: 'SSH hosts only.' })
  @MayBeAbsent()
  @IsSshAddress()
  address?: string;

  @ApiPropertyOptional({
    minimum: 1,
    maximum: 65535,
    description: 'SSH hosts only.',
  })
  @MayBeAbsent()
  @IsSshPort()
  port?: number;

  @ApiPropertyOptional({ description: 'SSH hosts only.' })
  @MayBeAbsent()
  @IsSshUser()
  username?: string;

  @ApiPropertyOptional({
    description: 'SSH hosts only. Pins this host key fingerprint.',
  })
  @MayBeAbsent()
  @IsHostKeyFingerprint()
  hostKeyFingerprint?: string;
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
  @Matches(authorizedKeyAddressPattern, { each: true })
  from?: string[];
}

export class AcceptHostKeyDto {
  @ApiProperty({
    description: 'The fingerprint the admin confirmed.',
    example: 'SHA256:...',
  })
  @IsString()
  @IsHostKeyFingerprint()
  fingerprint!: string;
}

export class HostPublicKeyDto implements SshHostPublicKey {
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

export class HostEnrolmentDto {
  @ApiProperty({
    description:
      'Shell command that starts the agent on the host in Docker. It holds a secret and works once.',
  })
  command!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  expiresAt!: string;
}

export class HostAgentCommandDto {
  @ApiProperty({
    description:
      'The shell command that starts an agent, with <token> in place of the token. A host that is added gets the command with its own.',
  })
  command!: string;
}

export class CreatedHostDto {
  @ApiProperty({ type: HostDto }) host!: HostDto;

  @ApiProperty({
    type: HostEnrolmentDto,
    nullable: true,
    description: 'Null for an SSH host.',
  })
  enrolment!: HostEnrolmentDto | null;

  @ApiProperty({
    type: HostPublicKeyDto,
    nullable: true,
    description: 'The key to authorize on an SSH host. Null for an agent host.',
  })
  publicKey!: HostPublicKeyDto | null;
}

export const hostEnrolmentDto = ({
  command,
  expiresAt,
}: HostEnrolment): HostEnrolmentDto => ({
  command,
  expiresAt: expiresAt.toISOString(),
});

/** The wire form of a host: dates as ISO strings. */
export const hostDto = (host: HostSummary): HostDto => {
  const { state, openEnrolment } = host;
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
    enabled: host.enabled,
    agent: host.agent && {
      version: host.agent.version,
      address: host.agent.address,
      duplicate: host.agent.duplicate && {
        at: host.agent.duplicate.at.toISOString(),
        address: host.agent.duplicate.address,
      },
    },
    openEnrolment: openEnrolment && {
      refusal: openEnrolment.refusal && {
        ...openEnrolment.refusal,
        at: openEnrolment.refusal.at.toISOString(),
      },
    },
    ssh: host.ssh,
    state: wire,
  };
};
