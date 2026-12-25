import {
  AndroidApplicationLifecycleStage,
  AndroidApplicationStatus,
} from '../../android-apps/contracts/android-application-status';
import { BackupSetupEligibilityService } from './backup-setup-eligibility.service';

const eligibility = ({
  devices = 0,
  externalDevices = 0,
  workflows = 0,
  hosts = 0,
  machines = 0,
  templates = 0,
  containers = 0,
  containerTemplates = 0,
  remoteDesktops = 0,
}: {
  devices?: number;
  externalDevices?: number;
  workflows?: number;
  hosts?: number;
  machines?: number;
  templates?: number;
  containers?: number;
  containerTemplates?: number;
  remoteDesktops?: number;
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
    { count: async () => ({ hosts, machines, templates }) },
    {
      count: async () => ({
        workspaces: containers,
        templates: containerTemplates,
      }),
    },
    { count: async () => remoteDesktops },
  );

describe('BackupSetupEligibilityService', () => {
  it('is empty without devices, workflows or virtual machine state', async () => {
    await expect(eligibility({}).check()).resolves.toEqual({
      empty: true,
      reasons: [],
    });
  });

  it('lists every kind of state the instance already holds', async () => {
    await expect(
      eligibility({
        devices: 1,
        externalDevices: 2,
        workflows: 3,
        hosts: 1,
        machines: 2,
        templates: 1,
        containers: 2,
        containerTemplates: 1,
        remoteDesktops: 2,
      }).check(),
    ).resolves.toEqual({
      empty: false,
      reasons: [
        'The instance has 1 device.',
        'The instance has 2 external devices.',
        'The instance has 3 workflows.',
        'The instance has 1 remote virtual machine host.',
        'The instance has 2 virtual machine records.',
        'The instance has 1 virtual machine template.',
        'The instance has 2 containers.',
        'The instance has 1 container template.',
        'The instance has 2 remote desktops.',
      ],
    });
  });

  it('is not empty with only an external device or a workflow', async () => {
    expect((await eligibility({ externalDevices: 1 }).check()).empty).toBe(
      false,
    );
    expect((await eligibility({ workflows: 1 }).check()).empty).toBe(false);
  });

  it.each(['hosts', 'machines', 'templates'])(
    'is not empty with only virtual machine %s',
    async (kind) => {
      expect((await eligibility({ [kind]: 1 }).check()).empty).toBe(false);
    },
  );

  it.each(['containers', 'containerTemplates', 'remoteDesktops'])(
    'is not empty with only %s',
    async (kind) => {
      expect((await eligibility({ [kind]: 1 }).check()).empty).toBe(false);
    },
  );
});
