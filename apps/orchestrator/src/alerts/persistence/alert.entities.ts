import type {
  AlertDeliveryProblem,
  AlertDestinationType,
  AlertKind,
  AlertReason,
} from '@rebroid/core/contracts/alert-values';
import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity({ name: 'alerts' })
export class AlertRow {
  @PrimaryColumn({ type: 'varchar' })
  id!: string;

  @Column({ type: 'varchar' })
  kind!: AlertKind;

  @Column({ type: 'varchar' })
  hostId!: string;

  @Column({ type: 'varchar', nullable: true })
  hostName!: string | null;

  /** Empty when it is about the host itself, so that the index of open alerts tells them apart. */
  @Column({ type: 'varchar' })
  target!: string;

  @Column({ type: 'varchar', nullable: true })
  targetId!: string | null;

  @Column({ type: 'varchar', nullable: true })
  reason!: AlertReason | null;

  @Column({ type: 'real', nullable: true })
  value!: number | null;

  @Column({ type: 'real', nullable: true })
  limitValue!: number | null;

  @Column({ type: 'integer', nullable: true })
  minutes!: number | null;

  @Column({ type: 'datetime' })
  startedAt!: Date;

  @Column({ type: 'datetime', nullable: true })
  endedAt!: Date | null;
}

/** A rule that an administrator changed. The others are as core defines them. */
@Entity({ name: 'alert_rules' })
export class AlertRuleRow {
  @PrimaryColumn({ type: 'varchar' })
  kind!: AlertKind;

  @Column({ type: 'boolean' })
  enabled!: boolean;

  @Column({ type: 'real', nullable: true })
  limitValue!: number | null;

  @Column({ type: 'integer', nullable: true })
  minutes!: number | null;
}

@Entity({ name: 'alert_destinations' })
export class AlertDestinationRow {
  @PrimaryColumn({ type: 'varchar' })
  id!: string;

  @Column({ type: 'varchar' })
  name!: string;

  @Column({ type: 'varchar' })
  type!: AlertDestinationType;

  @Column({ type: 'boolean' })
  enabled!: boolean;

  /** Whether accounts that are no administrators may send messages here. */
  @Column({ type: 'boolean', default: false })
  openToAll!: boolean;

  /** The host name of the address, which may be shown. */
  @Column({ type: 'varchar' })
  server!: string;

  /** The whole address and its token, sealed with the orchestrator keyring. */
  @Column({ type: 'text' })
  sealedTarget!: string;

  @Column({ type: 'datetime', nullable: true })
  lastSentAt!: Date | null;

  @Column({ type: 'varchar', nullable: true })
  problem!: AlertDeliveryProblem | null;

  @Column({ type: 'integer', nullable: true })
  problemStatus!: number | null;

  @Column({ type: 'datetime' })
  createdAt!: Date;
}

export type AlertEvent = 'started' | 'ended';

/** Word of an alert that a destination has not got yet. */
@Entity({ name: 'alert_messages' })
export class AlertMessageRow {
  @PrimaryColumn({ type: 'varchar' })
  alertId!: string;

  @PrimaryColumn({ type: 'varchar' })
  destinationId!: string;

  @PrimaryColumn({ type: 'varchar' })
  event!: AlertEvent;

  @Column({ type: 'integer' })
  attempts!: number;

  @Column({ type: 'datetime' })
  nextAttemptAt!: Date;
}
