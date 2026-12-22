import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { hostKinds, hostStates } from '@rebroid/core/virtual-machines/common';
import type { HostEnrolment } from '../../libvirt/contracts/libvirt-hosts.port';
import type { SshHostPublicKey } from '../../libvirt/contracts/ssh-host';
import type {
  HostKind,
  HostOpenEnrolment,
  HostSshSummary,
  HostState,
  HostSummary,
} from '@rebroid/libvirt-adapter/contracts';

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

export class HostAgentCommandDto {
  @ApiProperty({
    description:
      'The docker run command that starts an agent. <token> stands for the token until there is one.',
  })
  command!: string;

  @ApiProperty({ description: 'A Compose file that does the same.' })
  compose!: string;
}

/** Holds a secret and works once. */
export class HostEnrolmentDto extends HostAgentCommandDto {
  @ApiProperty({ type: String, format: 'date-time' })
  expiresAt!: string;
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
  compose,
  expiresAt,
}: HostEnrolment): HostEnrolmentDto => ({
  command,
  compose,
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
