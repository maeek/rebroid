import { createHash } from 'node:crypto';
import type { ManagedAutomationTarget } from '../../android-apps/contracts/android-apps-automation.port';

export const shortcutRuntimeKey = (target: ManagedAutomationTarget) =>
  createHash('sha256')
    .update(
      JSON.stringify([
        target.id,
        target.ownerUserId,
        target.containerId,
        target.containerStartedAt,
        target.profileMode,
        target.profileName || 'default',
      ]),
    )
    .digest('hex');
