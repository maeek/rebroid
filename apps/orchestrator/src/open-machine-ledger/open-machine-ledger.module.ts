import { Module } from '@nestjs/common';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { OpenMachineLedger } from './open-machine-ledger';

@Module({
  imports: [FeatureFlagsModule],
  providers: [OpenMachineLedger],
  exports: [OpenMachineLedger],
})
export class OpenMachineLedgerModule {}
