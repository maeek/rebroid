import { it, expect } from 'vitest';
import { VirtualMachineSetupStateService } from './virtual-machine-setup-state.service';

it('counts remote hosts, machine records and templates, not the local host', async () => {
  const kinds = ['local', 'agent', 'ssh'] as const;
  const state = new VirtualMachineSetupStateService(
    {
      list: () =>
        kinds.map((kind, index) => ({
          id: `host-${index}`,
          name: `Host ${index}`,
          kind,
          enabled: false,
          agent: null,
          openEnrolment: null,
          ssh: null,
          state: { state: 'disabled' },
        })),
    },
    { count: () => Promise.resolve(3) },
    { count: () => Promise.resolve(1) },
  );

  await expect(state.count()).resolves.toEqual({
    'remote virtual machine host': 2,
    'virtual machine record': 3,
    'virtual machine template': 1,
  });
});
