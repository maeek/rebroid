import type {
  ScheduledTaskActionContribution,
  ScheduledTaskActionRegistryPort,
} from '../../../scheduled-tasks/contracts/scheduled-task-actions.port';
import { AndroidAppsScheduledTaskActions } from './android-apps-scheduled-task-actions';

const cleanup = jest.fn();
const registered: ScheduledTaskActionContribution[] = [];
const registry: ScheduledTaskActionRegistryPort = {
  register: (action) => registered.push(action),
};
new AndroidAppsScheduledTaskActions(registry, { cleanup } as never);
const action = registered[0]!;

it('keeps the stored type and predefined key', () => {
  expect(action.type).toBe('clean_runtime_logs');
  expect(action.predefined?.map((task) => task.key)).toEqual([
    'clean-runtime-logs',
  ]);
});

it.each([true, [1], -1, 3651])(
  'rejects invalid saved log retention (%j) before cleanup',
  async (value) => {
    const payload = { retentionDays: value };
    expect(() => action.normalizePayload?.(payload)).toThrow(
      'retentionDays must be an integer',
    );
    await expect(async () =>
      action.run(payload, { taskName: 'T' }),
    ).rejects.toThrow('retentionDays must be an integer');
    expect(cleanup).not.toHaveBeenCalled();
  },
);
