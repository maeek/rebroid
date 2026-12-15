import type { useTranslations } from 'next-intl'

/** Translates the tree's placeholders and summaries; `platformDetails.inspect.tree`. */
export type InspectTreeTranslator = ReturnType<typeof useTranslations<'platformDetails.inspect.tree'>>

/** A Docker inspect document as rows people can scan, filter and copy. */
export type InspectValueNode = {
  kind: 'value'
  path: string
  key: string
  text: string
  /** Placeholder values (null, empty strings and empty collections) read as muted. */
  muted: boolean
  copyValue?: string
}

export type InspectGroupNode = {
  kind: 'group'
  path: string
  key: string
  summary: string
  children: InspectNode[]
  copyValue: string
}

export type InspectNode = InspectValueNode | InspectGroupNode

const assignment = /^([^=\s]+)=([\s\S]*)$/
const itemLabelKeys = ['Name', 'Destination', 'Target', 'Type', 'Id', 'ID'] as const

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const itemLabel = (t: InspectTreeTranslator, value: unknown, index: number) => {
  if (isRecord(value)) {
    for (const key of itemLabelKeys) {
      const label = value[key]
      if (typeof label === 'string' && label.trim()) return label
    }
  }
  return t('item', { number: index + 1 })
}

const valueNode = (t: InspectTreeTranslator, path: string, key: string, value: unknown): InspectValueNode => {
  if (value === null || value === undefined) return { kind: 'value', path, key, text: 'null', muted: true }
  if (typeof value === 'string')
    return value
      ? { kind: 'value', path, key, text: value, muted: false, copyValue: value }
      : { kind: 'value', path, key, text: t('empty'), muted: true }
  if (Array.isArray(value)) return { kind: 'value', path, key, text: t('none'), muted: true }
  if (isRecord(value)) return { kind: 'value', path, key, text: t('none'), muted: true }
  const text = typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint' ? String(value) : ''
  return { kind: 'value', path, key, text, muted: false, copyValue: text }
}

const childNodes = (
  t: InspectTreeTranslator,
  value: unknown[] | Record<string, unknown>,
  path: string
): InspectNode[] => {
  if (!Array.isArray(value)) {
    // Plain values first, then the groups, so short facts are not buried under long sections.
    const nodes = Object.entries(value).map(([key, child]) => node(t, `${path}.${key}`, key, child))
    return [...nodes.filter(item => item.kind === 'value'), ...nodes.filter(item => item.kind === 'group')]
  }
  // Env style lists (`KEY=value`) read better as their own keys and values.
  if (value.every(item => typeof item === 'string' && assignment.test(item)))
    return value.map((item, index) => {
      const [, key, assigned] = assignment.exec(item as string) ?? []
      return valueNode(t, `${path}[${index}]`, key ?? String(index), assigned)
    })
  return value.map((item, index) =>
    node(
      t,
      `${path}[${index}]`,
      isRecord(item) || Array.isArray(item) ? itemLabel(t, item, index) : String(index),
      item
    )
  )
}

const containerSize = (value: unknown) => {
  if (Array.isArray(value)) return value.length
  return isRecord(value) ? Object.keys(value).length : 0
}

const node = (t: InspectTreeTranslator, path: string, key: string, value: unknown): InspectNode => {
  const container = Array.isArray(value) || isRecord(value)
  const size = containerSize(value)
  if (!container || size === 0) return valueNode(t, path, key, value)
  return {
    kind: 'group',
    path,
    key,
    summary: Array.isArray(value) ? t('itemCount', { count: size }) : t('fieldCount', { count: size }),
    children: childNodes(t, value as unknown[] | Record<string, unknown>, path),
    copyValue: JSON.stringify(value, null, 2)
  }
}

export const buildInspectTree = (t: InspectTreeTranslator, value: unknown): InspectNode[] => {
  if (Array.isArray(value) || isRecord(value)) return childNodes(t, value, '$')
  return [valueNode(t, '$', t('value'), value)]
}

/** Keeps rows whose key or value contains the query, with the groups that lead to them. */
export const filterInspectTree = (nodes: InspectNode[], query: string): InspectNode[] => {
  const needle = query.trim().toLocaleLowerCase()
  if (!needle) return nodes
  return nodes.flatMap(item => {
    if (item.key.toLocaleLowerCase().includes(needle)) return [item]
    if (item.kind === 'value') return item.text.toLocaleLowerCase().includes(needle) ? [item] : []
    const children = filterInspectTree(item.children, needle)
    return children.length ? [{ ...item, children }] : []
  })
}

export const countInspectValues = (nodes: InspectNode[]): number =>
  nodes.reduce((total, item) => total + (item.kind === 'value' ? 1 : countInspectValues(item.children)), 0)

export const inspectGroups = (nodes: InspectNode[], depth = 0): { path: string; depth: number }[] =>
  nodes.flatMap(item =>
    item.kind === 'group' ? [{ path: item.path, depth }, ...inspectGroups(item.children, depth + 1)] : []
  )
