import { Module } from '@nestjs/common';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { OPEN_MACHINE_LEDGER } from './contracts/open-machine-ledger.port';
import { OpenMachineLedger } from './open-machine-ledger';

@Module({
  imports: [FeatureFlagsModule],
  providers: [
    OpenMachineLedger,
    { provide: OPEN_MACHINE_LEDGER, useExisting: OpenMachineLedger },
  ],
  exports: [OPEN_MACHINE_LEDGER],
})
export class OpenMachineLedgerModule {}
