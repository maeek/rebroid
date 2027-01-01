import 'server-only'
import { schemaOf, type NamedAction } from '@/server/public-api/named-actions'
import { runNamedAction, type OperationInput } from '@/server/public-api/run-operation'
import type { OperationActor } from '@/server/auth/operation-actor'

const pageSize = 100
/** More than a loop of a workflow goes through. */
const mostPages = 10

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

const listOf = (page: unknown) => {
  if (!isRecord(page)) return undefined
  const key = ['items', 'events'].find(name => Array.isArray(page[name]))
  return key === undefined ? undefined : { key, entries: page[key] as unknown[], total: Number(page.total) }
}

/** Runs an action that reads. A list comes as a whole, because no step asks for its next page. */
export const readAll = async (
  action: NamedAction,
  input: OperationInput,
  actor: OperationActor,
  signal: AbortSignal
): Promise<unknown> => {
  const isPaged = action.op.query && 'pageSize' in (schemaOf(action.op.query).properties ?? {})
  if (!isPaged) return runNamedAction(action, input, actor, signal)
  const readPage = (page: number) =>
    runNamedAction(action, { ...input, query: { ...input.query, page, pageSize } }, actor, signal)
  const first = await readPage(1)
  const list = listOf(first)
  if (!list) return first
  const entries = [...list.entries]
  for (let page = 2; page <= mostPages && (page - 1) * pageSize < list.total; page++)
    entries.push(...(listOf(await readPage(page))?.entries ?? []))
  return { ...(first as Record<string, unknown>), [list.key]: entries }
}
