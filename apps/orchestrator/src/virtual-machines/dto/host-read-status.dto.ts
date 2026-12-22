import { ApiProperty } from '@nestjs/swagger';
import type { HostKind } from '@rebroid/libvirt-adapter/contracts';
import type { HostReadStatus } from '../inventory/inventory-read-types';
import { hostKinds, hostStates } from './host.dto';

/** What a read says about one host's inventory. */
export class HostReadStatusDto {
  @ApiProperty() hostId!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ enum: hostKinds }) kind!: HostKind;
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
