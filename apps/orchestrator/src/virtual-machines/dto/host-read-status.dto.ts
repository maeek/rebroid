import { ApiProperty } from '@nestjs/swagger';
import type { HostReadStatus } from '../inventory/inventory-read-types';

const hostStates = [
  'disabled',
  'connecting',
  'connected',
  'unreachable',
  'unsupported',
  'host-key-changed',
] as const satisfies readonly HostReadStatus['state'][];

/** What a read says about one host's inventory. */
export class HostReadStatusDto {
  @ApiProperty() hostId!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ enum: ['local', 'ssh'] }) kind!: 'local' | 'ssh';
  @ApiProperty({ enum: hostStates }) state!: HostReadStatus['state'];

  @ApiProperty({
    description:
      'False until the host has been read once since Rebroid started (and after it is disabled): an empty list then means "not known yet", not "no machines".',
  })
  available!: boolean;

  @ApiProperty({
    description:
      'True when the inventory is the last known one, because the host is down or is being read again.',
  })
  stale!: boolean;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'When the inventory was last known to be current.',
  })
  refreshedAt!: string | null;
}

export const hostReadStatusDto = (host: HostReadStatus): HostReadStatusDto => ({
  hostId: host.hostId,
  name: host.name,
  kind: host.kind,
  state: host.state,
  available: host.available,
  stale: host.stale,
  refreshedAt: host.refreshedAt?.toISOString() ?? null,
});
