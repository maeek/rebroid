import { Module } from '@nestjs/common';
import {
  MANAGED_RUNTIMES,
  type ManagedRuntimeOwner,
} from './managed-runtimes.port';

/** Import this from a module whose machines run in managed containers. */
@Module({
  providers: [
    {
      provide: MANAGED_RUNTIMES,
      useFactory: (): ManagedRuntimeOwner[] => [],
    },
  ],
  exports: [MANAGED_RUNTIMES],
})
export class ManagedRuntimesModule {}
