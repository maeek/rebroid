import { Inject, Injectable } from '@nestjs/common';
import {
  ANDROID_APPS_BACKUP,
  type AndroidAppsBackupPort,
} from '../../android-apps/contracts/android-apps-backup.port';
import {
  EXTERNAL_DEVICE_INVENTORY,
  type ExternalDeviceInventoryPort,
} from '../../android-apps/contracts/external-device-inventory.port';
import {
  WORKFLOW_INVENTORY,
  type WorkflowInventoryPort,
} from '../../automations/contracts/workflow-inventory.port';
import {
  VIRTUAL_MACHINE_SETUP_STATE,
  type VirtualMachineSetupStatePort,
} from '../../virtual-machines/contracts/virtual-machine-setup-state.port';
import type { BackupSetupEligibilityPort } from '../contracts/backup-setup-eligibility.port';

const held = (count: number, noun: string) =>
  `The instance has ${count} ${noun}${count === 1 ? '' : 's'}.`;

/**
 * The orchestrator's side of the setup-screen check: no managed devices,
 * external devices, workflows or virtual machine state. Web separately requires that it holds only
 * the initial administrator.
 */
@Injectable()
export class BackupSetupEligibilityService implements BackupSetupEligibilityPort {
  constructor(
    @Inject(ANDROID_APPS_BACKUP)
    private readonly devices: Pick<AndroidAppsBackupPort, 'listDevices'>,
    @Inject(EXTERNAL_DEVICE_INVENTORY)
    private readonly externalDevices: ExternalDeviceInventoryPort,
    @Inject(WORKFLOW_INVENTORY)
    private readonly workflows: WorkflowInventoryPort,
    @Inject(VIRTUAL_MACHINE_SETUP_STATE)
    private readonly virtualMachines: VirtualMachineSetupStatePort,
  ) {}

  async check() {
    const [devices, externalDevices, workflows, vms] = await Promise.all([
      this.devices.listDevices().then((list) => list.length),
      this.externalDevices.listExternalDevices().then((list) => list.length),
      this.workflows.countWorkflows(),
      this.virtualMachines.count(),
    ]);
    const reasons = [
      devices ? held(devices, 'device') : null,
      externalDevices ? held(externalDevices, 'external device') : null,
      workflows ? held(workflows, 'workflow') : null,
      vms.hosts ? held(vms.hosts, 'remote virtual machine host') : null,
      vms.machines ? held(vms.machines, 'virtual machine record') : null,
      vms.templates ? held(vms.templates, 'virtual machine template') : null,
    ].filter((reason): reason is string => reason !== null);
    return { empty: reasons.length === 0, reasons };
  }
}
