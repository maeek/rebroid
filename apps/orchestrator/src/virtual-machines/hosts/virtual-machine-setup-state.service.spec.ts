import { VirtualMachineSetupStateService } from './virtual-machine-setup-state.service';

it('counts remote hosts, machine records and templates, not the local host', async () => {
  const kinds = ['local', 'ssh', 'ssh'] as const;
  const state = new VirtualMachineSetupStateService(
    {
      list: () =>
        kinds.map((kind, index) => ({
          id: `host-${index}`,
          name: `Host ${index}`,
          kind,
          state: { state: 'disabled' },
        })),
    },
    { count: () => Promise.resolve(3) },
    { count: () => Promise.resolve(1) },
  );

  await expect(state.count()).resolves.toEqual({
    hosts: 2,
    machines: 3,
    templates: 1,
  });
});
