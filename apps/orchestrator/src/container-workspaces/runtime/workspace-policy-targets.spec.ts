import { it, expect } from 'vitest';
import { openWorkspaceWorld } from '../testing/workspace-world';
import { WorkspacePolicyTargets } from './workspace-policy-targets';

it('says that a workspace may run without the firewall where the LAN is open', async () => {
  const world = await openWorkspaceWorld({ allowLan: true });
  try {
    const targets = new WorkspacePolicyTargets(
      { getOrThrow: () => true } as never,
      world.rows,
    );
    const { id } = await world.create();
    await world.settled(id);
    expect(await targets.findRestrictedRuntimePolicyTargets()).toMatchObject([
      { id, runsWithoutFirewall: true },
    ]);
  } finally {
    await world.close();
  }
});
