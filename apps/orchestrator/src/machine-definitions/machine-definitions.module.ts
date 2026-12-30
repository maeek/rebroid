import { Module } from '@nestjs/common';
import {
  MACHINE_DEFINITIONS,
  type MachineDefinitions,
} from './contracts/machine-definitions.port';

/** Import this from a module whose machines are defined outside Rebroid's database. */
@Module({
  providers: [
    {
      provide: MACHINE_DEFINITIONS,
      useFactory: (): MachineDefinitions[] => [],
    },
  ],
  exports: [MACHINE_DEFINITIONS],
})
export class MachineDefinitionsModule {}
