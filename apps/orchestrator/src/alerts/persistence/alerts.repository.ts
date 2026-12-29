import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  In,
  IsNull,
  LessThan,
  LessThanOrEqual,
  Not,
  Repository,
} from 'typeorm';
import {
  AlertDestinationRow,
  AlertMessageRow,
  AlertRow,
} from './alert.entities';

export interface EndedAlert {
  id: string;
  /** Nobody is told of the end of an alert about something that is gone. */
  tell: boolean;
}

@Injectable()
export class AlertsRepository {
  constructor(
    @InjectRepository(AlertRow) private readonly alerts: Repository<AlertRow>,
    @InjectRepository(AlertMessageRow)
    private readonly messages: Repository<AlertMessageRow>,
  ) {}

  open(): Promise<AlertRow[]> {
    return this.alerts.find({
      where: { endedAt: IsNull() },
      order: { startedAt: 'DESC', id: 'ASC' },
    });
  }

  ended(count: number): Promise<AlertRow[]> {
    return this.alerts.find({
      where: { endedAt: Not(IsNull()) },
      order: { endedAt: 'DESC', id: 'ASC' },
      take: count,
    });
  }

  /** Stores what changed together with the messages about it, so that none is lost to a restart. */
  async apply(
    started: readonly AlertRow[],
    ended: readonly EndedAlert[],
    now: Date,
  ): Promise<void> {
    await this.alerts.manager.transaction(async (manager) => {
      const alerts = manager.getRepository(AlertRow);
      for (const row of started) await alerts.insert(row);
      if (ended.length > 0)
        await alerts.update(
          { id: In(ended.map(({ id }) => id)) },
          { endedAt: now },
        );
      const destinations = await manager
        .getRepository(AlertDestinationRow)
        .findBy({ enabled: true });
      const told = [
        ...started.map(({ id }) => ({ id, event: 'started' as const })),
        ...ended
          .filter(({ tell }) => tell)
          .map(({ id }) => ({ id, event: 'ended' as const })),
      ];
      const messages = manager.getRepository(AlertMessageRow);
      for (const destination of destinations)
        for (const { id, event } of told)
          await messages.insert({
            alertId: id,
            destinationId: destination.id,
            event,
            attempts: 0,
            nextAttemptAt: now,
          });
    });
  }

  async deleteEndedBefore(time: Date): Promise<void> {
    await this.alerts.delete({ endedAt: LessThan(time) });
  }

  // ---- messages ----

  /** What is due, by destination, with the alerts it is about, the oldest first. */
  async due(
    now: Date,
  ): Promise<Map<string, { message: AlertMessageRow; alert: AlertRow }[]>> {
    const messages = await this.messages.findBy({
      nextAttemptAt: LessThanOrEqual(now),
    });
    const alerts = new Map(
      (
        await this.alerts.findBy({
          id: In([...new Set(messages.map(({ alertId }) => alertId))]),
        })
      ).map((alert) => [alert.id, alert]),
    );
    const due = new Map<
      string,
      { message: AlertMessageRow; alert: AlertRow }[]
    >();
    for (const message of messages) {
      const alert = alerts.get(message.alertId);
      if (!alert) continue;
      const list = due.get(message.destinationId) ?? [];
      list.push({ message, alert });
      due.set(message.destinationId, list);
    }
    for (const list of due.values())
      list.sort((a, b) => timeOf(a).getTime() - timeOf(b).getTime());
    return due;
  }

  async deleteMessages(messages: readonly AlertMessageRow[]): Promise<void> {
    if (messages.length > 0) await this.messages.remove([...messages]);
  }

  async saveMessages(messages: readonly AlertMessageRow[]): Promise<void> {
    if (messages.length > 0) await this.messages.save([...messages]);
  }
}

const timeOf = ({
  message,
  alert,
}: {
  message: AlertMessageRow;
  alert: AlertRow;
}) => (message.event === 'ended' && alert.endedAt) || alert.startedAt;
