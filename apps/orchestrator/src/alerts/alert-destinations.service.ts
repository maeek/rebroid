import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { alertLimits } from '@rebroid/core/contracts/alert-values';
import type {
  AlertDestination,
  AlertDestinations,
  AlertTarget,
  RequestAlertMessage,
  SaveAlertDestination,
} from '@rebroid/core/contracts/alerts';
import { randomUUID } from 'node:crypto';
import { errorBody } from '../common/errors/error-body';
import { AlertDeliveryService } from './delivery/alert-delivery.service';
import { plainMessage, testMessage } from './delivery/alert-text';
import { addressOf, sealTarget } from './delivery/destination-target';
import type { AlertDestinationRow } from './persistence/alert.entities';
import { AlertDestinationsRepository } from './persistence/alert-destinations.repository';

const viewOf = (row: AlertDestinationRow): AlertDestination => ({
  id: row.id,
  name: row.name,
  type: row.type,
  enabled: row.enabled,
  openToAll: row.openToAll,
  server: row.server,
  lastSentAt: row.lastSentAt?.toISOString() ?? null,
  problem: row.problem && { code: row.problem, status: row.problemStatus },
  createdAt: row.createdAt.toISOString(),
});

const notFound = () =>
  new NotFoundException(
    errorBody('not_found', 'The alert destination does not exist.'),
  );

const stored = (id: string, target: AlertTarget) => ({
  type: target.type,
  server: addressOf(target).hostname,
  sealedTarget: sealTarget(id, target),
  // It says nothing about the new address.
  problem: null,
  problemStatus: null,
});

/** Where alerts are sent. An address comes in and is never answered. */
@Injectable()
export class AlertDestinationsService {
  constructor(
    private readonly rows: AlertDestinationsRepository,
    private readonly delivery: AlertDeliveryService,
  ) {}

  async list(): Promise<AlertDestinations> {
    return { destinations: (await this.rows.list()).map(viewOf) };
  }

  async create({
    target,
    openToAll = false,
    ...request
  }: SaveAlertDestination): Promise<AlertDestination> {
    if (!target)
      throw new BadRequestException(
        errorBody('validation', 'A new destination needs a target.'),
      );
    const id = randomUUID();
    const row: AlertDestinationRow = {
      ...request,
      ...stored(id, target),
      id,
      openToAll,
      lastSentAt: null,
      createdAt: new Date(),
    };
    if (!(await this.rows.insertWithin(alertLimits.destinations, row)))
      throw new ConflictException(
        errorBody(
          'alert_destination_limit_reached',
          `Alerts can be sent to ${alertLimits.destinations} destinations.`,
        ),
      );
    return viewOf(row);
  }

  /** Keeps the address when the request has none. */
  async update(
    id: string,
    { target, ...request }: SaveAlertDestination,
  ): Promise<AlertDestination> {
    const changes = { ...request, ...(target && stored(id, target)) };
    if (!(await this.rows.update(id, changes))) throw notFound();
    return this.view(id);
  }

  async remove(id: string): Promise<void> {
    if (!(await this.rows.delete(id))) throw notFound();
  }

  /** Sends a message there, also while the destination is off. How it went is in the answer. */
  async test(id: string): Promise<AlertDestination> {
    const row = await this.rows.find(id);
    if (!row) throw notFound();
    await this.delivery.sendTo(row, testMessage());
    return this.view(id);
  }

  /** Sends a message of an account there. One that the account may not use does not exist for it. */
  async send(
    id: string,
    { administrator, title, text }: RequestAlertMessage,
  ): Promise<AlertDestination> {
    const row = await this.rows.find(id);
    if (!row || (!administrator && !row.openToAll)) throw notFound();
    if (!row.enabled)
      throw new ConflictException(
        errorBody('conflict', `The destination ${row.name} is turned off.`),
      );
    await this.delivery.sendTo(row, plainMessage(text, title));
    return this.view(id);
  }

  private async view(id: string): Promise<AlertDestination> {
    const row = await this.rows.find(id);
    if (!row) throw notFound();
    return viewOf(row);
  }
}
