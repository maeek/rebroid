import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  alertKinds,
  alertRuleDefinitions,
} from '@rebroid/core/contracts/alert-values';
import type {
  AlertRules,
  SaveAlertRules,
} from '@rebroid/core/contracts/alerts';
import { Repository } from 'typeorm';
import type { AlertLimits } from './contracts/alert-sources.port';
import { AlertRuleRow } from './persistence/alert.entities';

/** What is watched and from when it is an alert. Everything is on until an administrator turns it off. */
@Injectable()
export class AlertRulesService {
  constructor(
    @InjectRepository(AlertRuleRow)
    private readonly rows: Repository<AlertRuleRow>,
  ) {}

  async list(): Promise<AlertRules> {
    const changed = new Map(
      (await this.rows.find()).map((row) => [row.kind, row]),
    );
    return {
      rules: alertKinds.map((kind) => {
        const { limit, minutes } = alertRuleDefinitions[kind];
        const row = changed.get(kind);
        return {
          kind,
          enabled: row?.enabled ?? true,
          limit: limit ? (row?.limitValue ?? limit.default) : null,
          minutes: minutes ? (row?.minutes ?? minutes.default) : null,
        };
      }),
    };
  }

  async save({ rules }: SaveAlertRules): Promise<AlertRules> {
    await this.rows.save(
      rules.map(({ limit, ...rule }) => ({ ...rule, limitValue: limit })),
    );
    return this.list();
  }

  async limits(): Promise<AlertLimits> {
    const { rules } = await this.list();
    return new Map(
      rules
        .filter(({ enabled }) => enabled)
        .map(({ kind, limit, minutes }) => [kind, { limit, minutes }]),
    );
  }
}
