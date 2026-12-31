import { describe, it, expect } from 'vitest';
import { BackupSetupEligibilityService } from './backup-setup-eligibility.service';

const check = (...counts: Record<string, number>[]) =>
  new BackupSetupEligibilityService(
    counts.map((count) => () => Promise.resolve(count)),
  ).check();

describe('BackupSetupEligibilityService', () => {
  it('names everything the instance already holds', async () => {
    await expect(
      check(
        { device: 1, 'external device': 2 },
        { workflow: 0 },
        { 'egress gateway': 1 },
      ),
    ).resolves.toEqual({
      empty: false,
      reasons: [
        'The instance has 1 device.',
        'The instance has 2 external devices.',
        'The instance has 1 egress gateway.',
      ],
    });
  });
});
