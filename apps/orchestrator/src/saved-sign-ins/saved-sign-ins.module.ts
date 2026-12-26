import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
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
export class SavedSignInsModule {}
