import { Injectable, type OnModuleInit } from '@nestjs/common';
import { OpenMachineLedger } from '../../../open-machine-ledger/open-machine-ledger';
import { registerOpenDeviceCounter } from './open-device-quota';

/** Feeds the open-machine ledger with this domain's open devices. */
@Injectable()
export class AndroidAppsOpenMachineCounter implements OnModuleInit {
  constructor(private readonly ledger: OpenMachineLedger) {}

  onModuleInit() {
    registerOpenDeviceCounter(this.ledger);
  }
}
