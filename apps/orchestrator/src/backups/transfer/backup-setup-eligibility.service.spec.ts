import { describe, it, expect } from 'vitest';
import { BackupSetupEligibilityService } from './backup-setup-eligibility.service';

const check = (...counts: Record<string, number>[]) =>
  new BackupSetupEligibilityService(
    counts.map((count) => () => Promise.resolve(count)),
  ).check();

describe('BackupSetupEligibilityService', () => {
  it('is empty when nothing was set up', async () => {
    await expect(check({ device: 0 }, { workflow: 0 })).resolves.toEqual({
      empty: true,
      reasons: [],
    });
  });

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

  it('fails when one of the counts cannot be read', async () => {
    const service = new BackupSetupEligibilityService([
      () => Promise.reject(new Error('database is locked')),
    ]);
    await expect(service.check()).rejects.toThrow('database is locked');
  });
});
