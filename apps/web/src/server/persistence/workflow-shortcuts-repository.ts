import { randomUUID } from 'node:crypto'
import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { machineShortcutInput, workflowShortcutInput } from '@/server/shortcuts/schemas'
import { getDatabase } from './database'
import type {
  MachineShortcutInput,
  SavedShortcut,
  ShortcutIdentity,
  ShortcutScope,
  WorkflowShortcut,
  WorkflowShortcutInput
} from '@/shared/contracts/workflow-shortcut'
import type { AssistantMark } from '@rebroid/core/access/assistant-mark'
import type Database from 'better-sqlite3'

interface ShortcutRow {
  id: string
  schema_version: number
  revision: number
  settings: string
  target_name: string
  workflow_name: string
  created_at: string
  updated_at: string
  changed_by_assistants: string | null
}

function decode(row: ShortcutRow): SavedShortcut {
  if (row.schema_version !== 1) throw new Error('Unsupported shortcut version')
  const input: unknown = JSON.parse(row.settings)
  const metadata = {
    id: row.id,
    schemaVersion: 1 as const,
    revision: row.revision,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    targetName: row.target_name
  }
  if (input && typeof input === 'object' && 'kind' in input && input.kind === 'device')
    return { ...machineShortcutInput.parse(input), ...metadata }
  return {
    ...workflowShortcutInput.parse(input),
    ...metadata,
    workflowName: row.workflow_name,
    ...(row.changed_by_assistants !== null && { changedByAssistant: true as const })
  }
}

const lists = new WeakMap<
  Database.Database,
  {
    all: Database.Statement<[string, number], ShortcutRow>
    scoped: Database.Statement<[string, string, number], ShortcutRow>
  }
>()

export function listShortcuts(owner: string, scope: ShortcutScope, limit = -1) {
  const db = getDatabase()
  let queries = lists.get(db)
  if (!queries) {
    queries = {
      all: db.prepare('SELECT * FROM workflow_shortcuts WHERE user_id = ? ORDER BY created_at, id LIMIT ?'),
      scoped: db.prepare(
        'SELECT * FROM workflow_shortcuts WHERE user_id = ? AND target_kind = ? ORDER BY created_at, id LIMIT ?'
      )
    }
    lists.set(db, queries)
  }
  const rows = scope === 'all' ? queries.all.all(owner, limit) : queries.scoped.all(owner, scope, limit)
  return rows.map(decode)
}

const changed = () =>
  new PublicActionError('This shortcut changed or was removed. Refresh your shortcuts and try again.', {
    code: 'conflict',
    status: 409
  })

export function getShortcut(owner: string, { id, revision }: ShortcutIdentity) {
  const row = getDatabase()
    .prepare<[string, string, number], ShortcutRow>(
      'SELECT * FROM workflow_shortcuts WHERE user_id = ? AND id = ? AND revision = ?'
    )
    .get(owner, id, revision)
  if (!row) throw changed()
  return decode(row)
}

export function saveShortcut(
  owner: string,
  input: WorkflowShortcutInput,
  {
    targetName,
    workflowName,
    byAssistant
  }: Pick<WorkflowShortcut, 'targetName' | 'workflowName'> & {
    /** The AI assistants that save it, or null for a person. Undefined keeps what is known, for another token. */
    byAssistant?: AssistantMark | null
  },
  existing?: ShortcutIdentity
) {
  const saved = writeShortcut(owner, input, { targetName, workflowName, byAssistant }, existing)
  if (saved.kind === 'device') throw changed()
  return saved
}

export function saveMachineShortcut(
  owner: string,
  input: MachineShortcutInput,
  targetName: string,
  existing?: ShortcutIdentity
) {
  // Existing web databases require a non-null workflow_name even for a shortcut that only opens a machine.
  const saved = writeShortcut(owner, input, { targetName, workflowName: '' }, existing)
  if (saved.kind !== 'device') throw changed()
  return saved
}

function writeShortcut(
  owner: string,
  input: WorkflowShortcutInput | MachineShortcutInput,
  {
    targetName,
    workflowName,
    byAssistant
  }: { targetName: string; workflowName: string; byAssistant?: AssistantMark | null },
  existing?: ShortcutIdentity
) {
  const db = getDatabase()
  const settings = JSON.stringify(input)
  const now = new Date().toISOString()
  if (existing) {
    const row = db
      .prepare<unknown[], ShortcutRow>(
        `UPDATE workflow_shortcuts
      SET settings = ?, target_name = ?, workflow_name = ?, updated_at = ?, revision = revision + 1,
        changed_by_assistants = CASE WHEN ? THEN ? ELSE changed_by_assistants END
      WHERE user_id = ? AND id = ? AND revision = ?
        AND COALESCE(json_extract(settings, '$.kind'), 'workflow') = ?
      RETURNING *`
      )
      .get(
        settings,
        targetName,
        workflowName,
        now,
        Number(byAssistant !== undefined),
        byAssistant ?? null,
        owner,
        existing.id,
        existing.revision,
        'kind' in input ? input.kind : 'workflow'
      )
    if (!row) throw changed()
    return decode(row)
  }
  const row = db
    .prepare<unknown[], ShortcutRow>(
      `INSERT INTO workflow_shortcuts
    (id, user_id, settings, target_name, workflow_name, created_at, updated_at, changed_by_assistants)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`
    )
    .get(randomUUID(), owner, settings, targetName, workflowName, now, now, byAssistant ?? null)
  if (!row) throw new Error('Shortcut insert did not return a row')
  return decode(row)
}

/** The AI assistants that changed a shortcut last. Only its runs need to know which ones. */
export const readShortcutMark = (owner: string, id: string): AssistantMark | null =>
  getDatabase()
    .prepare<[string, string], Pick<ShortcutRow, 'changed_by_assistants'>>(
      'SELECT changed_by_assistants FROM workflow_shortcuts WHERE user_id = ? AND id = ?'
    )
    .get(owner, id)?.changed_by_assistants ?? null

export function deleteShortcuts(owner: string, shortcuts: ShortcutIdentity[]) {
  const db = getDatabase()
  const remove = db.prepare('DELETE FROM workflow_shortcuts WHERE user_id = ? AND id = ? AND revision = ?')
  db.transaction(() => {
    for (const { id, revision } of shortcuts) {
      if (!remove.run(owner, id, revision).changes) throw changed()
    }
  })()
}
