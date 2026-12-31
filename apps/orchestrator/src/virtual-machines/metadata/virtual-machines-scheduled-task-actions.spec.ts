import { describe, it, expect, vi } from 'vitest';
import type { MachineRef } from '@rebroid/libvirt-adapter/contracts';
import type { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import type { SavedSignInsPort } from '../../saved-sign-ins/contracts/saved-sign-ins.port';
import { ScheduledTaskActionsService } from '../../scheduled-tasks/services/scheduled-task-actions.service';
import type { MachineMetadataService } from './machine-metadata.service';
import { VirtualMachinesScheduledTaskActions } from './virtual-machines-scheduled-task-actions';
import { jobLogRecorder } from '../../job-log/testing/job-log-recorder';

describe('VirtualMachinesScheduledTaskActions', () => {
  const setup = (
    enabled = true,
    connectionIds: string[] = [],
    deleted: MachineRef[] = [],
  ) => {
    const sweep = vi.fn().mockResolvedValue({ deleted, connectionIds });
    const forget = vi.fn().mockResolvedValue(undefined);
    const flags = {
      isEnabled: () => enabled,
      assertEnabled: () => {
        if (!enabled) throw new Error('feature.virtual-machines is disabled.');
      },
    } as unknown as FeatureFlagsService;
    const registry = new ScheduledTaskActionsService(
      flags,
      jobLogRecorder().log,
    );
    new VirtualMachinesScheduledTaskActions(
      registry,
      { sweep } as unknown as MachineMetadataService,
      { forget } as unknown as SavedSignInsPort,
    );
    return { forget, registry, sweep };
  };

  it('registers the cleanup with a predefined daily task', () => {
    const { registry } = setup();

    expect(registry.listActions().map(({ type }) => type)).toContain(
      'clean_orphaned_vm_metadata',
    );
    expect(registry.predefinedTasks()).toEqual([
      expect.objectContaining({
        key: 'clean-orphaned-vm-metadata',
        actionType: 'clean_orphaned_vm_metadata',
        enabled: true,
        cronExpression: '45 3 * * *',
      }),
    ]);
  });

  it('forgets the sign-ins chosen for a machine and the remote desktops that went with its record', async () => {
    const { forget, registry } = setup(
      true,
      ['desk-1', 'desk-2'],
      [{ hostId: 'a', uuid: 'ABC' }],
    );

    await expect(
      registry.run('clean_orphaned_vm_metadata', null, 'Cleanup'),
    ).resolves.toEqual({ deleted: 1 });

    expect(forget).toHaveBeenCalledWith(['rdp:a/abc', 'desk-1', 'desk-2']);
  });
});
