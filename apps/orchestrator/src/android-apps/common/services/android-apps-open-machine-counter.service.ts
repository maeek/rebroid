import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import {
  OPEN_MACHINE_LEDGER,
  type OpenMachineLedgerPort,
} from '../../../open-machine-ledger/contracts/open-machine-ledger.port';
import { registerOpenDeviceCounter } from './open-device-quota';

/** Feeds the open-machine ledger with this domain's open devices. */
@Injectable()
export class AndroidAppsOpenMachineCounter implements OnModuleInit {
  constructor(
    @Inject(OPEN_MACHINE_LEDGER) private readonly ledger: OpenMachineLedgerPort,
  ) {}

  onModuleInit() {
    registerOpenDeviceCounter(this.ledger);
  }
}
