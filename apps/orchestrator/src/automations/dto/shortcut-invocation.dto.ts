import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsUUID, Min } from 'class-validator';

export class ShortcutInvocationDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  shortcutId!: string;

  @ApiProperty({ minimum: 1 })
  @IsInt()
  @Min(1)
  shortcutRevision!: number;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  invocationKey!: string;
}
