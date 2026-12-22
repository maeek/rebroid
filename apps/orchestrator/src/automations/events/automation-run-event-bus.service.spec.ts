import { AutomationRunEventsRepository } from '../persistence/automation-run-events.repository';
import { AutomationRunEventBus } from './automation-run-event-bus.service';
import type {
  AutomationRunEventRecord,
  AutomationRunEventType,
} from './automation-run-events.types';

const event = (
  sequence: number,
  type: AutomationRunEventType,
): AutomationRunEventRecord => ({
  id: `event-${sequence}`,
  runId: 'run-1',
  ownerUserId: 'owner-1',
  sequence,
  type,
  stepId: null,
  parentStepId: null,
  message: `event ${sequence}`,
  data: {},
  createdAt: new Date(sequence).toISOString(),
});

const openBus = (repository: Partial<AutomationRunEventsRepository>) => {
  const publish = jest.fn();
  return {
    bus: new AutomationRunEventBus(
      repository as AutomationRunEventsRepository,
      { publish },
    ),
    publish,
  };
};

const step = {
  runId: 'run-1',
  ownerUserId: 'owner-1',
  type: 'step.completed',
} as const;

describe('AutomationRunEventBus', () => {
  it('tells the owner about the run for every event, and about the lists only when the run itself changed', async () => {
    const { bus, publish } = openBus({
      enqueueRun: jest.fn().mockResolvedValue({
        run: {},
        events: [event(1, 'run.queued'), event(2, 'ai.user.message')],
      }),
      transitionRun: jest
        .fn()
        .mockResolvedValue({ run: {}, event: event(4, 'run.completed') }),
      recordStepOutcome: jest
        .fn()
        .mockResolvedValue(event(3, 'step.completed')),
    });

    await bus.enqueueRun({} as never);
    expect(publish.mock.calls).toEqual([
      ['run:run-1', { ownerUserId: 'owner-1' }],
      ['runs', { ownerUserId: 'owner-1' }],
      ['run:run-1', { ownerUserId: 'owner-1' }],
    ]);

    publish.mockClear();
    await bus.recordStepOutcome(step, {} as never);
    expect(publish.mock.calls).toEqual([
      ['run:run-1', { ownerUserId: 'owner-1' }],
    ]);

    publish.mockClear();
    await bus.transitionRun('run-1', {} as never);
    expect(publish.mock.calls).toEqual([
      ['run:run-1', { ownerUserId: 'owner-1' }],
      ['runs', { ownerUserId: 'owner-1' }],
    ]);
  });

  it('says nothing before an event is stored, or when it is refused', async () => {
    let store!: (event: AutomationRunEventRecord) => void;
    const stored = new Promise<AutomationRunEventRecord>((resolve) => {
      store = resolve;
    });
    const { bus, publish } = openBus({
      appendWhileRunning: jest
        .fn()
        .mockReturnValueOnce(stored)
        .mockResolvedValue(null),
      transitionRun: jest.fn().mockResolvedValue(null),
      recordStepOutcome: jest.fn().mockRejectedValue(new Error('disk full')),
    });

    const emitted = bus.emitWhileRunning(step);
    await Promise.resolve();
    expect(publish).not.toHaveBeenCalled();
    store(event(1, 'step.completed'));
    await expect(emitted).resolves.toBe(true);
    expect(publish).toHaveBeenCalledTimes(1);

    publish.mockClear();
    await expect(bus.emitWhileRunning(step)).resolves.toBe(false);
    await expect(bus.transitionRun('run-1', {} as never)).resolves.toBeNull();
    await expect(bus.recordStepOutcome(step, {} as never)).rejects.toThrow(
      'disk full',
    );
    expect(publish).not.toHaveBeenCalled();
  });
});
