import { Body, Controller, Get, Put } from '@nestjs/common';
import {
  updateStorageSettingsSchema,
  type StorageSettings,
  type StorageState,
} from '@rebroid/core/contracts/storage';
import { StorageService } from './storage.service';

@Controller('platform/storage')
export class StorageController {
  constructor(private readonly storage: StorageService) {}

  /**
   * Read where Rebroid and the machines on its own host keep their data. A size
   * that takes long is there at a later read.
   */
  @Get()
  read(): Promise<StorageState> {
    return this.storage.read();
  }

  @Put()
  update(
    @Body({ schema: updateStorageSettingsSchema }) dto: StorageSettings,
  ): Promise<StorageState> {
    return this.storage.update(dto);
  }
}
