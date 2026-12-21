import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import type { MachineSnapshot } from '../../libvirt/contracts/libvirt-machine-snapshots';

/** Letters, digits, dot, dash and underscore, starting with a letter or digit. */
export const snapshotNamePattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

const locations = ['internal', 'external', 'none'] as const;

export class MachineSnapshotDiskDto {
  @ApiProperty({
    description: 'The disk’s target in the guest, such as `vda`.',
  })
  target!: string;

  @ApiProperty({ enum: locations })
  location!: (typeof locations)[number];
}

export class MachineSnapshotDto {
  @ApiProperty()
  name!: string;

  @ApiProperty({ type: String, nullable: true })
  description!: string | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Milliseconds since the epoch.',
  })
  createdAtMs!: number | null;

  @ApiProperty({
    description:
      'The machine’s state when the snapshot was taken, such as `running`, `shutoff` or `disk-snapshot`.',
  })
  state!: string;

  @ApiProperty({ type: String, nullable: true })
  parent!: string | null;

  @ApiProperty()
  current!: boolean;

  @ApiProperty({ enum: locations })
  memory!: (typeof locations)[number];

  @ApiProperty({ type: [MachineSnapshotDiskDto] })
  disks!: MachineSnapshotDiskDto[];
}

export class CreateMachineSnapshotDto {
  @ApiProperty({ pattern: snapshotNamePattern.source, maxLength: 64 })
  @IsString()
  @Matches(snapshotNamePattern)
  name!: string;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;
}

export const machineSnapshotDto = (
  snapshot: MachineSnapshot,
): MachineSnapshotDto => ({
  name: snapshot.name,
  description: snapshot.description,
  createdAtMs: snapshot.createdAtMs,
  state: snapshot.state,
  parent: snapshot.parent,
  current: snapshot.current,
  memory: snapshot.memory,
  disks: snapshot.disks.map((disk) => ({
    target: disk.target,
    location: disk.location,
  })),
});
