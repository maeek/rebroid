import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { alertLimits } from '@rebroid/core/contracts/alert-values';
import type { Alerts, OpenAlerts } from '@rebroid/core/contracts/alerts';
import { startSampling } from '@rebroid/core/metric-history/sampling-timer';
import { randomUUID } from 'node:crypto';
import {
  CHANGE_BUS,
  type ChangeBus,
} from '../browser-events/contracts/change-bus.port';
import { getErrorMessage } from '../common/error-message';
import { AlertRulesService } from './alert-rules.service';
import { alertView } from './alert-view';
import {
  ALERT_SOURCES,
  type AlertLimits,
  type AlertSource,
  type AlertSubject,
} from './contracts/alert-sources.port';
import { AlertDeliveryService } from './delivery/alert-delivery.service';
import type { AlertRow } from './persistence/alert.entities';
import {
  AlertsRepository,
  type EndedAlert,
} from './persistence/alerts.repository';

const everyMs = 60_000;
/** After the hosts and the containers were measured. */
const offsetMs = 20_000;
const dayMs = 86_400_000;

const subjectOf = ({ kind, hostId, target }: AlertRow): AlertSubject => ({
  kind,
  hostId,
  target: target || null,
});
const keyOf = ({ kind, hostId, target }: AlertSubject) =>
  JSON.stringify([kind, hostId, target ?? '']);

/**
 * Looks once a minute at everything the other modules watch. What is wrong
 * stays one alert until it is fine again, over restarts too.
 */
@Injectable()
export class AlertsService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(AlertsService.name);
  private stop = () => undefined as void;

  constructor(
    @Inject(ALERT_SOURCES) private readonly sources: readonly AlertSource[],
    @Inject(CHANGE_BUS) private readonly changes: Pick<ChangeBus, 'publish'>,
    private readonly alerts: AlertsRepository,
    private readonly rules: AlertRulesService,
    private readonly delivery: AlertDeliveryService,
  ) {}

  onApplicationBootstrap() {
    this.stop = startSampling(
      () => everyMs,
      offsetMs,
      () =>
        this.look().catch((error: unknown) =>
          this.logger.warn(
            `Could not look for alerts: ${getErrorMessage(error, 'unknown error')}`,
          ),
        ),
    );
  }

  onModuleDestroy() {
    this.stop();
  }

  async open(): Promise<OpenAlerts> {
    return { open: (await this.alerts.open()).map(alertView) };
  }

  async list(): Promise<Alerts> {
    const [{ open }, ended] = await Promise.all([
      this.open(),
      this.alerts.ended(alertLimits.history),
    ]);
    return { open, ended: ended.map(alertView) };
  }

  async look(now = new Date()): Promise<void> {
    const [limits, open] = await Promise.all([
      this.rules.limits(),
      this.alerts.open(),
    ]);
    const results = await Promise.all(
      this.sources.map((source) => this.lookAt(source, limits, open, now)),
    );
    const started = results.flatMap((result) => result.started);
    const ended = results.flatMap((result) => result.ended);
    if (started.length > 0 || ended.length > 0) {
      await this.alerts.apply(started, ended, now);
      this.changes.publish('alerts', { ownerUserId: null });
    }
    await this.alerts.deleteEndedBefore(
      new Date(now.getTime() - alertLimits.historyDays * dayMs),
    );
    // A destination that is slow to answer does not hold up the next look.
    this.delivery.send(now);
  }

  /** A source that fails changes nothing of its alerts and keeps the others going. */
  private async lookAt(
    source: AlertSource,
    limits: AlertLimits,
    open: readonly AlertRow[],
    now: Date,
  ): Promise<{ started: AlertRow[]; ended: EndedAlert[] }> {
    const own = open.filter(({ kind }) => source.kinds.includes(kind));
    const isOn = source.kinds.some((kind) => limits.has(kind));
    // A rule that was turned off ends its alerts, and nobody is told.
    const off = own
      .filter(({ kind }) => !limits.has(kind))
      .map(({ id }) => ({ id, tell: false }));
    if (!isOn) return { started: [], ended: off };
    try {
      const check = await source.check(limits, now);
      const found = new Map(
        check.found
          .filter(({ kind }) => limits.has(kind))
          .map((finding) => [keyOf(finding), finding]),
      );
      const known = new Set(own.map((row) => keyOf(subjectOf(row))));
      const started = [...found]
        .filter(([key]) => !known.has(key))
        .map(([, finding]) => ({
          id: randomUUID(),
          kind: finding.kind,
          hostId: finding.hostId,
          hostName: finding.hostName,
          target: finding.target ?? '',
          targetId: finding.targetId ?? null,
          reason: finding.reason ?? null,
          value: finding.value ?? null,
          limitValue: limits.get(finding.kind)?.limit ?? null,
          minutes: limits.get(finding.kind)?.minutes ?? null,
          startedAt: now,
          endedAt: null,
        }));
      const ended = own
        .filter((row) => limits.has(row.kind))
        .filter((row) => !found.has(keyOf(subjectOf(row))))
        .flatMap((row) => {
          const end = check.endOf(subjectOf(row));
          return end ? [{ id: row.id, tell: end === 'recovered' }] : [];
        });
      return { started, ended: [...off, ...ended] };
    } catch (error) {
      this.logger.warn(
        `Could not check ${source.kinds.join(', ')}: ${getErrorMessage(error, 'unknown error')}`,
      );
      return { started: [], ended: off };
    }
  }
}
