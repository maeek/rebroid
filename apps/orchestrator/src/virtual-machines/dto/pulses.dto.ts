import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  Length,
  ValidateNested,
} from 'class-validator';

/** The most machines one read may ask for: a screenful of rows. */
const MAX_PULSE_MACHINES = 60;
const MAX_PULSE_HOSTS = 20;

const nullableNumber = { type: Number, nullable: true } as const;

export class PulseHostRefDto {
  @ApiProperty() @IsString() @Length(1, 128) hostId!: string;
  @ApiProperty({
    required: false,
    description:
      'Also send the stored points, for a chart with nothing drawn yet.',
  })
  @IsOptional()
  @IsBoolean()
  history?: boolean;
}

export class PulseMachineRefDto extends PulseHostRefDto {
  @ApiProperty({ format: 'uuid' }) @IsString() @Length(36, 36) uuid!: string;
}

export class PulsesRequestDto {
  @ApiProperty({
    type: PulseMachineRefDto,
    isArray: true,
    maxItems: MAX_PULSE_MACHINES,
  })
  @IsArray()
  @ArrayMaxSize(MAX_PULSE_MACHINES)
  @ValidateNested({ each: true })
  @Type(() => PulseMachineRefDto)
  machines!: PulseMachineRefDto[];

  @ApiProperty({
    type: PulseHostRefDto,
    isArray: true,
    maxItems: MAX_PULSE_HOSTS,
    required: false,
    description:
      'Hosts, for callers that see every machine; left out for others.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_PULSE_HOSTS)
  @ValidateNested({ each: true })
  @Type(() => PulseHostRefDto)
  hosts?: PulseHostRefDto[];
}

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
