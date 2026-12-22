import { ApiProperty } from '@nestjs/swagger';

export class RevokedConsoleSessionsDto {
  @ApiProperty({
    minimum: 0,
    description: 'Consoles closed and unopened sessions forgotten.',
  })
  revoked!: number;
}
