import type { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { OpenMachineLedger } from '../../open-machine-ledger/open-machine-ledger';
import { registerOpenDeviceCounter } from '../common/services/open-device-quota';

/**
 * A ledger with only the device counter, for tests that have no other domain. Android stays on: the fake decides the
 * other features, such as resource quotas.
 */
export function deviceLedger(features: Pick<FeatureFlagsService, 'isEnabled'>) {
  const ledger = new OpenMachineLedger({
    isEnabled: (key) => key === 'feature.android' || features.isEnabled(key),
  });
  registerOpenDeviceCounter(ledger);
  return ledger;
}
