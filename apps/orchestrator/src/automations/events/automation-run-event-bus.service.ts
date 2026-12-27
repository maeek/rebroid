import type { AutomationRunEvent } from '@rebroid/core/contracts/automation-runs';
import { Inject, Injectable } from '@nestjs/common';
import {
  CHANGE_BUS,
  type ChangeBus,
} from '../../browser-events/contracts/change-bus.port';
import { AutomationRunEventsRepository } from '../persistence/automation-run-events.repository';
import type { AutomationRunEventInput } from './automation-run-events.types';

@Injectable()
export class AutomationRunEventBus {
  constructor(
    private readonly events: AutomationRunEventsRepository,
    @Inject(CHANGE_BUS) private readonly changes: Pick<ChangeBus, 'publish'>,
  ) {}

  async enqueueRun(
    ...args: Parameters<AutomationRunEventsRepository['enqueueRun']>
  ) {
    const { run, events } = await this.events.enqueueRun(...args);
    for (const event of events) this.publish(event);
    return run;
  }

  async emitWhileRunning(input: AutomationRunEventInput) {
    const event = await this.events.appendWhileRunning(input);
    if (event) this.publish(event);
    return event !== null;
  }

  async emitWhileQueued(input: AutomationRunEventInput) {
    const event = await this.events.appendWhileQueued(input);
    if (event) this.publish(event);
  }

  async transitionRun(
    ...args: Parameters<AutomationRunEventsRepository['transitionRun']>
  ) {
    const result = await this.events.transitionRun(...args);
    if (!result) return null;
    this.publish(result.event);
    return result.run;
  }

  async recordStepOutcome(
    ...args: Parameters<AutomationRunEventsRepository['recordStepOutcome']>
  ) {
    const event = await this.events.recordStepOutcome(...args);
    if (event) this.publish(event);
    return event !== null;
  }

  /** Has browsers read a stored event. Lists of runs show none of its steps, so they only hear of the run itself. */
  publish({ runId, ownerUserId, type }: AutomationRunEvent) {
    this.changes.publish(`run:${runId}`, { ownerUserId });
    if (type.startsWith('run.')) this.changes.publish('runs', { ownerUserId });
  }

  async listPage(ownerUserId: string, runId: string, after: number) {
    const through = await this.events.latestSequence(ownerUserId, runId);
    const events = await this.events.listReplayPage(
      ownerUserId,
      runId,
      after,
      through,
    );
    const last = events.at(-1);
    return {
      events,
      nextAfter: last && last.sequence < through ? last.sequence : null,
    };
  }

  listConversationEvents(ownerUserId: string, runIds: string[]) {
    return this.events.listConversationEvents(ownerUserId, runIds);
  }

  findFailureDetails(ownerUserId: string, runId: string) {
    return this.events.findFailureDetails(ownerUserId, runId);
  }
}
