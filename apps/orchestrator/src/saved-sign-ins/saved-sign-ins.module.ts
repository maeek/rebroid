import { Inject, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import {
  SETUP_STATE,
  type SetupState,
} from '../setup-state/contracts/setup-state.port';
import { SetupStateModule } from '../setup-state/setup-state.module';
import { SAVED_SIGN_INS } from './contracts/saved-sign-ins.port';
import {
  SavedSignIn,
  SavedSignInUse,
} from './persistence/saved-sign-in.entity';
import { SavedSignInsRepository } from './persistence/saved-sign-ins.repository';
import { SavedSignInsController } from './saved-sign-ins.controller';
import { SavedSignInsService } from './saved-sign-ins.service';

/** The sign-ins that accounts save, for remote desktops and for those linked to a virtual machine. */
@Module({
  imports: [
    FeatureFlagsModule,
    SetupStateModule,
    TypeOrmModule.forFeature([SavedSignIn, SavedSignInUse]),
  ],
  controllers: [SavedSignInsController],
  providers: [
    SavedSignInsRepository,
    SavedSignInsService,
    { provide: SAVED_SIGN_INS, useExisting: SavedSignInsService },
  ],
  exports: [SAVED_SIGN_INS],
})
export class SavedSignInsModule {
  constructor(
    @Inject(SETUP_STATE) setup: SetupState[],
    signIns: SavedSignInsRepository,
  ) {
    setup.push(async () => ({ 'saved sign-in': await signIns.count() }));
  }
}
