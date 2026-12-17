import { Module } from '@nestjs/common';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { OPEN_MACHINE_LEDGER } from './contracts/open-machine-ledger.port';
import { OWNER_OPEN_DEVICE_LIMIT } from './contracts/owner-open-device-limit.port';
import { OwnerOpenDeviceLimitService } from './owner-open-device-limit.service';
import { OpenMachineLedger } from './open-machine-ledger';

@Module({
  imports: [FeatureFlagsModule],
  providers: [
    OpenMachineLedger,
    { provide: OPEN_MACHINE_LEDGER, useExisting: OpenMachineLedger },
    OwnerOpenDeviceLimitService,
    {
      provide: OWNER_OPEN_DEVICE_LIMIT,
      useExisting: OwnerOpenDeviceLimitService,
    },
  ],
  exports: [OPEN_MACHINE_LEDGER, OWNER_OPEN_DEVICE_LIMIT],
})
export class OpenMachineLedgerModule {}
