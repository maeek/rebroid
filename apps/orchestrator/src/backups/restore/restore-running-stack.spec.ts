import { describe, it, expect } from 'vitest';
import { refuseRunningStack, StackRunningError } from './restore-running-stack';

describe('refuseRunningStack', () => {
  const stopped = {
    runningDeviceRuntimes: () => Promise.resolve([] as string[]),
    orchestratorAnswers: () => Promise.resolve(false),
    containersOnDatabases: () => Promise.resolve([] as string[]),
  };

  it('lets a restore run while the stack is stopped', async () => {
    await expect(refuseRunningStack(stopped)).resolves.toBeUndefined();
  });

  it('refuses while device runtimes run', async () => {
    const error = await refuseRunningStack({
      ...stopped,
      runningDeviceRuntimes: () => Promise.resolve(['rebroid-signal']),
    }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(StackRunningError);
    expect((error as Error).message).toContain('rebroid-signal');
    expect((error as Error).message).toContain('--force');
  });

  it('refuses while Rebroid runs in another container', async () => {
    const refused = refuseRunningStack({
      ...stopped,
      containersOnDatabases: () => Promise.resolve(['rebroid-rebroid-1']),
    });

    await expect(refused).rejects.toBeInstanceOf(StackRunningError);
    await expect(refused).rejects.toThrow(/rebroid-rebroid-1.*--force/);
  });

  it('refuses while the orchestrator answers', async () => {
    await expect(
      refuseRunningStack({
        ...stopped,
        orchestratorAnswers: () => Promise.resolve(true),
      }),
    ).rejects.toThrow(/orchestrator is running/);
  });
});
