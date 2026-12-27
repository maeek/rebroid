import { Inject, Injectable } from '@nestjs/common';
import {
  SETUP_STATE,
  type SetupState,
} from '../../setup-state/contracts/setup-state.port';
import type { BackupSetupEligibilityPort } from '../contracts/backup-setup-eligibility.port';

/**
 * The orchestrator's side of the setup-screen check: nothing that people set up.
 * Web separately requires that it holds only the initial administrator.
 */
@Injectable()
export class BackupSetupEligibilityService implements BackupSetupEligibilityPort {
  constructor(@Inject(SETUP_STATE) private readonly states: SetupState[]) {}

  async check() {
    const counts = await Promise.all(this.states.map((state) => state()));
    const reasons = counts.flatMap((count) =>
      Object.entries(count)
        .filter(([, amount]) => amount > 0)
        .map(
          ([noun, amount]) =>
            `The instance has ${amount} ${noun}${amount === 1 ? '' : 's'}.`,
        ),
    );
    return { empty: reasons.length === 0, reasons };
  }
}
