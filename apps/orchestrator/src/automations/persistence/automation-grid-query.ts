import {
  containerHostOf,
  deviceHostId,
  noMachineHostId,
} from '@rebroid/core/automation/stored-target';
import type { AutomationsGridQuery } from '@rebroid/core/contracts/automations';
import { parseAutomationGridSort } from '@rebroid/core/automation/grid-sort';
import type { Repository } from 'typeorm';
import {
  Automation,
  AutomationLastStatus,
} from '../entities/automation.entity';
import {
  AutomationRun,
  AutomationRunStatus,
} from '../entities/automation-run.entity';
import type { AutomationTrigger } from '../entities/automation-trigger.entity';
import { latestAutomationRunId } from './automation-runs.repository';

type GridResource = Automation | AutomationTrigger;
type GridKind = 'workflows' | 'triggers';
type GridRow<T> = T & { latestRun?: AutomationRun };

const workflowTags = "json_each(resource.definitionJson, '$.metadata.tags')";
const triggerTags =
  "json_each(CASE WHEN json_valid(resource.tagsJson) THEN resource.tagsJson ELSE '[]' END)";
const workflowTagName =
  "CASE WHEN tag.type = 'object' THEN json_extract(tag.value, '$.name') END";
const triggerTagName = `CASE tag.type WHEN 'text' THEN trim(tag.value)
  WHEN 'object' THEN trim(json_extract(tag.value, '$.name')) END`;

const dates = {
  createdAt: 'julianday(resource.createdAt)',
  updatedAt: 'julianday(resource.updatedAt)',
  nextRunAt: 'julianday(resource.nextRunAt)',
  lastRunAt:
    'julianday(coalesce(run.completedAt, run.startedAt, run.createdAt))',
} as const;

const gridStatus = (kind: GridKind) => {
  const enqueueFailure =
    kind === 'triggers'
      ? `WHEN resource.lastEnqueueFailureAt IS NOT NULL AND
       (run.id IS NULL OR julianday(resource.lastEnqueueFailureAt) > julianday(run.createdAt))
       THEN '${AutomationLastStatus.Failed}'`
      : '';
  return `CASE ${enqueueFailure}
    WHEN run.id IS NULL THEN '${AutomationLastStatus.NeverRun}'
    WHEN run.status = '${AutomationRunStatus.Success}' THEN '${AutomationLastStatus.Success}'
    WHEN run.status = '${AutomationRunStatus.Failed}' THEN '${AutomationLastStatus.Failed}'
    WHEN run.status = '${AutomationRunStatus.Canceled}' THEN '${AutomationLastStatus.Canceled}'
    ELSE '${AutomationLastStatus.Running}' END`;
};

const sortedStrings = (rows: { value: string }[]) =>
  rows
    .map(({ value }) => value)
    .sort((left, right) => left.localeCompare(right));

export interface GridTargetRow {
  kind: AutomationTrigger['targetKind'];
  hostId: string;
  id: string;
}

/** Splits the targets of schedules by kind. */
export const gridTargets = (rows: readonly GridTargetRow[]) => ({
  targetDeviceIds: rows
    .filter(({ kind, hostId }) => kind === null && hostId !== noMachineHostId)
    .map(({ id }) => id),
  targetVirtualMachines: rows
    .filter(({ kind }) => kind === 'virtual-machine')
    .map(({ hostId, id }) => ({ hostId, uuid: id })),
  targetContainerWorkspaces: rows
    .filter(({ kind }) => kind === 'container-workspace')
    .map(({ id }) => ({ id })),
  targetContainers: rows
    .filter(({ kind }) => kind === 'container')
    .map(({ hostId, id }) => ({ name: id, ...containerHostOf(hostId) })),
});

export const readAutomationGridPage = async <T extends GridResource>(
  repository: Repository<T>,
  kind: GridKind,
  input: AutomationsGridQuery & { enabled?: string },
) => {
  const ownerUserId = input.ownerUserId.trim();
  const page = Math.max(Math.trunc(input.page ?? 1), 1);
  const pageSize = Math.min(Math.max(Math.trunc(input.pageSize ?? 20), 1), 100);
  const workflows = kind === 'workflows';
  const tags = workflows ? workflowTags : triggerTags;
  const tagName = workflows ? workflowTagName : triggerTagName;
  const tagCondition = `typeof(${tagName}) = 'text' AND ${tagName} <> '' AND length(${tagName}) <= 48`;
  const status = gridStatus(kind);

  const base = repository
    .createQueryBuilder('resource')
    .where('resource.ownerUserId = :ownerUserId', { ownerUserId });
  const query = base
    .clone()
    .leftJoinAndMapOne(
      'resource.latestRun',
      AutomationRun,
      'run',
      `run.id = (${latestAutomationRunId(workflows ? 'automationId' : 'automationTriggerId')})`,
    )
    .select('resource')
    .addSelect([
      'run.id',
      'run.status',
      'run.error',
      'run.createdAt',
      'run.startedAt',
      'run.completedAt',
    ]);

  const search = input.q?.trim().toLowerCase();
  if (search) {
    const searchFields = ['resource.name', 'resource.description'];
    if (!workflows) {
      query.leftJoin(
        Automation,
        'workflow',
        'workflow.id = resource.automationId AND workflow.ownerUserId = resource.ownerUserId',
      );
      searchFields.push('resource.targetDeviceId', 'resource.profileName');
    }
    searchFields.push(status);
    if (!workflows) searchFields.push('workflow.name');
    searchFields.push(
      `(SELECT group_concat(${tagName}, ' ') FROM ${tags} tag WHERE ${tagCondition})`,
    );
    const text = searchFields.map((field) => `nullif(${field}, '')`).join(', ');
    query.andWhere(
      `instr(rebroid_lower(concat_ws(' ', ${text})), :search) > 0`,
      { search },
    );
  }
  const tag = input.tag?.trim();
  if (tag) {
    query.andWhere(
      `EXISTS (SELECT 1 FROM ${tags} tag WHERE ${tagName} = :tag AND ${tagCondition})`,
      { tag },
    );
  }
  if (input.targetDeviceId) {
    const targetCondition = workflows
      ? `EXISTS (SELECT 1 FROM automation_triggers target
           WHERE target.ownerUserId = resource.ownerUserId AND target.automationId = resource.id
           AND target.targetHostId = :targetHostId AND target.targetDeviceId = :targetDeviceId)`
      : 'resource.targetHostId = :targetHostId AND resource.targetDeviceId = :targetDeviceId';
    query.andWhere(targetCondition, {
      targetHostId: input.targetHostId ?? deviceHostId,
      targetDeviceId: input.targetDeviceId,
    });
  }
  if (!workflows && input.enabled) {
    query.andWhere('resource.enabled = :enabled', {
      enabled: Number(input.enabled === 'true'),
    });
  }
  if (input.status)
    query.andWhere(`(${status}) = :status`, { status: input.status });
  if (input.lastRun === 'never') query.andWhere('run.id IS NULL');
  else if (input.lastRun && input.lastRun !== 'all') {
    const days = { '7d': 7, '30d': 30, '90d': 90 }[input.lastRun];
    const cutoff = new Date(Date.now() - days * 86_400_000).toISOString();
    query.andWhere(`${dates.lastRunAt} >= julianday(:cutoff)`, { cutoff });
  }

  const sortFields: Record<string, string> = {
    name: 'rebroid_lower(resource.name)',
    enabled: 'resource.enabled',
    lastStatus: status,
    ...dates,
  };
  const total = await query.getCount();
  for (const { id, desc } of parseAutomationGridSort(input.sort, kind)) {
    const nullable = id === 'lastRunAt' || id === 'nextRunAt';
    query.addOrderBy(
      sortFields[id],
      desc ? 'DESC' : 'ASC',
      nullable ? (desc ? 'NULLS FIRST' : 'NULLS LAST') : undefined,
    );
  }
  const items: GridRow<T>[] = await query
    .addOrderBy('resource.id', 'ASC')
    .limit(pageSize)
    .offset((page - 1) * pageSize)
    .getMany();
  const table = workflows ? 'automations' : 'automation_triggers';
  const tagRows = await repository.manager.query<{ value: string }[]>(
    `SELECT DISTINCT ${tagName} AS value FROM ${table} resource, ${tags} tag
     WHERE resource.ownerUserId = ? AND ${tagCondition}`,
    [ownerUserId],
  );
  const targetRows = await repository.manager
    .createQueryBuilder()
    .select('DISTINCT target.targetDeviceId', 'value')
    .from('automation_triggers', 'target')
    .where('target.ownerUserId = :ownerUserId', { ownerUserId })
    .andWhere('target.targetHostId = :deviceHostId', { deviceHostId })
    .getRawMany<{ value: string }>();

  return {
    items,
    total,
    page,
    pageSize,
    facets: {
      tags: sortedStrings(tagRows),
      targetDeviceIds: sortedStrings(targetRows),
    },
  };
};
