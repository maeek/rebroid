import { requiresFirewallPolicy } from '../../network-policy/contracts/firewall-policy-requirement';
import { alice, openWorkspaceWorld } from '../testing/workspace-world';
import { WorkspacePolicyTargets } from './workspace-policy-targets';

it('names every workspace that has a container, with rules that keep Rebroid out', async () => {
  const world = await openWorkspaceWorld();
  try {
    const targets = new WorkspacePolicyTargets(
      { getOrThrow: () => false } as never,
      world.rows,
    );
    const create = async (start: boolean) => {
      const { id } = await world.workspaces.create(alice, undefined, {
        name: 'Work',
        imageId: 'browser',
        start,
      });
      await world.settled(id);
      return id;
    };
    const first = await create(true);
    const second = await create(true);
    await create(false);
    // Something else could start the container again, so it keeps its rules.
    await world.workspaces.stop(alice, second);
    await world.settled(second);

    const all = await targets.findRestrictedRuntimePolicyTargets();
    expect(all.map(({ id }) => id).sort()).toEqual([first, second].sort());
    for (const target of all) {
      expect(target).toMatchObject({
        kind: 'container-workspace',
        networkPolicyEnabled: true,
        networkPolicyAllowInternet: true,
        networkPolicyAllowCidrs: '[]',
        reachesRebroid: false,
        runsWithoutFirewall: false,
      });
      expect(requiresFirewallPolicy(target)).toBe(true);
    }
    expect(
      await targets.findRestrictedRuntimePolicyTargets([first]),
    ).toMatchObject([{ id: first, containerId: 'container-1' }]);
  } finally {
    await world.close();
  }
});

it('says that a workspace may run without the firewall where the LAN is open', async () => {
  const world = await openWorkspaceWorld({ allowLan: true });
  try {
    const targets = new WorkspacePolicyTargets(
      { getOrThrow: () => true } as never,
      world.rows,
    );
    const { id } = await world.workspaces.create(alice, undefined, {
      name: 'Work',
      imageId: 'browser',
    });
    await world.settled(id);
    expect(await targets.findRestrictedRuntimePolicyTargets()).toMatchObject([
      { id, runsWithoutFirewall: true },
    ]);
  } finally {
    await world.close();
  }
});
