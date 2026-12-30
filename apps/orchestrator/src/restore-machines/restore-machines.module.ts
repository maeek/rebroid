import { Module } from '@nestjs/common';
import {
  RESTORE_MACHINES,
  type RestoreMachines,
} from './contracts/restore-machines.port';

/** Import this from a module whose machines a restore must stop. */
@Module({
  providers: [
    { provide: RESTORE_MACHINES, useFactory: (): RestoreMachines[] => [] },
  ],
  exports: [RESTORE_MACHINES],
})
export class RestoreMachinesModule {}
