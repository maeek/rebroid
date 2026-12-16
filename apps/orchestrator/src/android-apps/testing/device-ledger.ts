import type { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { OpenMachineLedger } from '../../open-machine-ledger/open-machine-ledger';
import { registerOpenDeviceCounter } from '../common/services/open-device-quota';

/** A ledger with only the device counter, for tests that have no other domain. */
export function deviceLedger(features: Pick<FeatureFlagsService, 'isEnabled'>) {
  const ledger = new OpenMachineLedger(features);
  registerOpenDeviceCounter(ledger);
  return ledger;
}
