import { ApiProperty } from '@nestjs/swagger';

const nullableNumber = { type: Number, nullable: true } as const;

class PulseHistoryDto {
  @ApiProperty({
    type: Number,
    isArray: true,
    description:
      'When each point was sampled, epoch milliseconds, oldest first.',
  })
  at!: number[];
  @ApiProperty({
    type: Number,
    isArray: true,
    description: 'Share of CPU busy over each interval, 0 to 1.',
  })
  cpu!: number[];
  @ApiProperty({
    type: 'array',
    items: { type: 'number', nullable: true },
    description: 'Share of memory in use, 0 to 1; null where unknown.',
  })
  memory!: (number | null)[];
}

class PulseDto {
  @ApiProperty({
    ...nullableNumber,
    description:
      'When the newest point was sampled; null without one in the last two minutes.',
  })
  at!: number | null;
  @ApiProperty({ ...nullableNumber, description: 'Share of CPU busy, 0 to 1.' })
  cpu!: number | null;
  @ApiProperty({
    ...nullableNumber,
    description: 'Share of memory in use, 0 to 1.',
  })
  memory!: number | null;
  @ApiProperty(nullableNumber) memoryUsedBytes!: number | null;
  @ApiProperty(nullableNumber) memoryTotalBytes!: number | null;
  @ApiProperty({ type: PulseHistoryDto, required: false })
  history?: PulseHistoryDto;
}

export class HostPulseDto extends PulseDto {
  @ApiProperty() hostId!: string;
}

export class MachinePulseDto extends HostPulseDto {
  @ApiProperty({ format: 'uuid' }) uuid!: string;
}

export class PulsesResponseDto {
  @ApiProperty({ type: MachinePulseDto, isArray: true })
  machines!: MachinePulseDto[];
  @ApiProperty({ type: HostPulseDto, isArray: true })
  hosts!: HostPulseDto[];
}
