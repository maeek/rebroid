import { Module } from '@nestjs/common';
import { SETUP_STATE, type SetupState } from './contracts/setup-state.port';

/** Import this from a module that stores what people set up. */
@Module({
  providers: [{ provide: SETUP_STATE, useFactory: (): SetupState[] => [] }],
  exports: [SETUP_STATE],
})
export class SetupStateModule {}
