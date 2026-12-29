import { Body, Controller, Get, Put } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  storageStateSchema,
  updateStorageSettingsSchema,
  type StorageSettings,
  type StorageState,
} from '@rebroid/core/contracts/storage';
import { StorageService } from './storage.service';

@ApiTags('platform')
@Controller('platform/storage')
export class StorageController {
  constructor(private readonly storage: StorageService) {}

  @Get()
  @ApiOperation({
    summary:
      'Read where Rebroid and the machines on its own host keep their data. A size that takes long is there at a later read.',
  })
  @ApiOkResponse({ standardSchema: storageStateSchema })
  read(): Promise<StorageState> {
    return this.storage.read();
  }

  @Put()
  @ApiOperation({ summary: 'Change how much free space new work must leave.' })
  @ApiOkResponse({ standardSchema: storageStateSchema })
  update(
    @Body({ schema: updateStorageSettingsSchema }) dto: StorageSettings,
  ): Promise<StorageState> {
    return this.storage.update(dto);
  }
}
