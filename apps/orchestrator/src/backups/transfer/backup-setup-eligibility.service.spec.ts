import {
  AndroidApplicationLifecycleStage,
  AndroidApplicationStatus,
} from '../../android-apps/contracts/android-application-status';
import { BackupSetupEligibilityService } from './backup-setup-eligibility.service';

const eligibility = ({
  devices = 0,
  externalDevices = 0,
  workflows = 0,
}: {
  devices?: number;
  externalDevices?: number;
  workflows?: number;
}) =>
  new BackupSetupEligibilityService(
    {
      listDevices: async () =>
        Array.from({ length: devices }, (_, index) => ({
          id: `device-${index}`,
          name: `Device ${index}`,
          ownerUserId: null,
          status: AndroidApplicationStatus.Stopped,
          lifecycleStage: AndroidApplicationLifecycleStage.Stopped,
          containerImage: 'redroid/redroid:14',
          persistentVolumes: [],
        })),
    },
    {
      listExternalDevices: async () =>
        Array.from({ length: externalDevices }, (_, index) => ({
          id: `external-${index}`,
          name: `Phone ${index}`,
        })),
    },
    { countWorkflows: async () => workflows },
  );

describe('BackupSetupEligibilityService', () => {
  it('is empty without devices, external devices or workflows', async () => {
    await expect(eligibility({}).check()).resolves.toEqual({
      empty: true,
      reasons: [],
    });
  });

  it('lists every kind of state the instance already holds', async () => {
    await expect(
      eligibility({ devices: 1, externalDevices: 2, workflows: 3 }).check(),
    ).resolves.toEqual({
      empty: false,
      reasons: [
        'The instance has 1 device.',
        'The instance has 2 external devices.',
        'The instance has 3 workflows.',
      ],
    });
  });

  it('is not empty with only an external device or a workflow', async () => {
    expect((await eligibility({ externalDevices: 1 }).check()).empty).toBe(
      false,
    );
    expect((await eligibility({ workflows: 1 }).check()).empty).toBe(false);
  });
});
