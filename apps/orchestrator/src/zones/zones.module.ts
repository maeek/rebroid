import { Inject, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import {
  SETUP_STATE,
  type SetupState,
} from '../setup-state/contracts/setup-state.port';
import { SetupStateModule } from '../setup-state/setup-state.module';
import { ZONES } from './contracts/zones.port';
import { ZoneRow } from './persistence/zone.entity';
import { ZonesController } from './zones.controller';
import { ZonesService } from './zones.service';

/** Who may run machines on which agents. It knows no kind of machine. */
@Module({
  imports: [
    FeatureFlagsModule,
    SetupStateModule,
    TypeOrmModule.forFeature([ZoneRow]),
  ],
  controllers: [ZonesController],
  providers: [ZonesService, { provide: ZONES, useExisting: ZonesService }],
  exports: [ZONES],
})
export class ZonesModule {
  constructor(@Inject(SETUP_STATE) setup: SetupState[], zones: ZonesService) {
    // The default zone is there from the start.
    setup.push(async () => ({ zone: zones.list().length - 1 }));
  }
}
