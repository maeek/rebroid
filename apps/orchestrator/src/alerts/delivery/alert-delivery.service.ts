import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
} from '@nestjs/common';
import {
  CHANGE_BUS,
  type ChangeBus,
} from '../../browser-events/contracts/change-bus.port';
import { getErrorMessage } from '../../common/error-message';
import { alertView } from '../alert-view';
import type {
  AlertDestinationRow,
  AlertMessageRow,
  AlertRow,
} from '../persistence/alert.entities';
import { AlertDestinationsRepository } from '../persistence/alert-destinations.repository';
import { AlertsRepository } from '../persistence/alerts.repository';
import { alertMessage, type AlertMessage } from './alert-text';
import { openTarget } from './destination-target';
import { sendMessage, type DeliveryFailure } from './send-message';

/** How long each further attempt waits. After the last one the message is given up. */
const retryMinutes = [1, 5, 15, 60, 240];

/** Sends word of alerts to their destinations, and again later to one that did not take it. */
@Injectable()
export class AlertDeliveryService implements OnModuleDestroy {
  private readonly logger = new Logger(AlertDeliveryService.name);
  private running: Promise<void> | null = null;

  constructor(
    private readonly alerts: AlertsRepository,
    private readonly destinations: AlertDestinationsRepository,
    @Inject(CHANGE_BUS) private readonly changes: Pick<ChangeBus, 'publish'>,
  ) {}

  async onModuleDestroy() {
    await this.running;
  }

  /** Starts sending what is due, unless that is still going on. */
  send(now: Date): void {
    this.running ??= this.sendDue(now)
      .catch((error: unknown) =>
        this.logger.warn(
          `Could not send alerts: ${getErrorMessage(error, 'unknown error')}`,
        ),
      )
      .finally(() => {
        this.running = null;
      });
  }

  /** Until what `send` started is done. */
  async settled(): Promise<void> {
    await this.running;
  }

  /** Sends one message now and keeps how that went. */
  async sendTo(
    destination: AlertDestinationRow,
    message: AlertMessage,
  ): Promise<DeliveryFailure | null> {
    const target = openTarget(destination.id, destination.sealedTarget);
    const failure = target
      ? await sendMessage(target, message)
      : { problem: 'locked' as const, status: null };
    await this.destinations.update(destination.id, {
      problem: failure?.problem ?? null,
      problemStatus: failure?.status ?? null,
      ...(!failure && { lastSentAt: new Date() }),
    });
    return failure;
  }

  private async sendDue(now: Date) {
    const due = await this.alerts.due(now);
    if (due.size === 0) return;
    const destinations = new Map(
      (await this.destinations.list()).map((row) => [row.id, row]),
    );
    await Promise.all(
      [...due].map(([id, items]) =>
        this.sendAll(destinations.get(id), items, now),
      ),
    );
    this.changes.publish('alerts', { ownerUserId: null });
  }

  private async sendAll(
    destination: AlertDestinationRow | undefined,
    items: { message: AlertMessageRow; alert: AlertRow }[],
    now: Date,
  ) {
    const messages = items.map(({ message }) => message);
    const failure =
      destination?.enabled &&
      (await this.sendTo(
        destination,
        alertMessage(
          items.map(({ message, alert }) => ({
            event: message.event,
            alert: alertView(alert),
          })),
        ),
      ));
    if (!failure) {
      await this.alerts.deleteMessages(messages);
      return;
    }
    const isLast = ({ attempts }: AlertMessageRow) =>
      attempts >= retryMinutes.length;
    await this.alerts.deleteMessages(messages.filter(isLast));
    await this.alerts.saveMessages(
      messages
        .filter((message) => !isLast(message))
        .map((message) => ({
          ...message,
          attempts: message.attempts + 1,
          nextAttemptAt: new Date(
            now.getTime() + retryMinutes[message.attempts] * 60_000,
          ),
        })),
    );
  }
}
