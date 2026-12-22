import { ApiProperty } from '@nestjs/swagger';
import type { MachineSnapshot } from '@rebroid/libvirt-adapter/contracts';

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
