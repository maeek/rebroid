import { createHash } from 'node:crypto';
import type { ScreenPort } from '../../workflow-targets/contracts/screen-ports';

type IdentifiedScreen = Pick<ScreenPort, 'identity'>;

export interface DeviceTargetSession {
  id: string;
  fingerprint: string;
}

export const createTargetSession = (
  screen: IdentifiedScreen,
): DeviceTargetSession => {
  const fingerprint = createHash('sha256')
    .update(screen.identity())
    .digest('hex')
    .slice(0, 16);
  return {
    id: `target-${fingerprint}`,
    fingerprint,
  };
};

export const assertTargetSession = (
  expected: DeviceTargetSession,
  screen: IdentifiedScreen,
) => {
  const current = createTargetSession(screen);
  if (current.fingerprint !== expected.fingerprint) {
    throw new Error(
      `Automation target changed from ${expected.fingerprint} to ${current.fingerprint}; a fresh observation is required.`,
    );
  }
};
