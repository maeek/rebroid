import {
  followsSecretOption,
  isSecretVariable,
  maskSecrets,
  maskVariable,
  secretMask,
  withheldValue
} from '@/shared/model/secret-values'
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
  /** Stays covered until someone asks for it. */
  secret: boolean
  /** Rebroid did not hand out this value. */
  withheld: boolean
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

const valueText = (t: InspectTreeTranslator, value: unknown) => {
  if (value === null || value === undefined) return { text: 'null', muted: true }
  if (typeof value === 'string') return value ? { text: value, muted: false } : { text: t('empty'), muted: true }
  if (Array.isArray(value) || isRecord(value)) return { text: t('none'), muted: true }
  const known = typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint'
  return { text: known ? String(value) : '', muted: false }
}

const valueNode = (
  t: InspectTreeTranslator,
  path: string,
  key: string,
  value: unknown,
  secret = typeof value === 'string' && isSecretVariable(key, value)
): InspectValueNode => {
  const { text, muted } = valueText(t, value)
  const withheld = value === withheldValue
  return {
    kind: 'value',
    path,
    key,
    text,
    muted,
    ...(muted || withheld ? {} : { copyValue: text }),
    secret,
    withheld
  }
}

/** Whether an entry of a list is a secret: by its own text, or as the value of the option before it. */
const isSecretItem = (items: unknown[], index: number) => {
  const item = items[index]
  if (typeof item !== 'string') return false
  const previous = items[index - 1]
  return isSecretVariable('', item) || followsSecretOption(typeof previous === 'string' ? previous : undefined, item)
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
    isRecord(item) || Array.isArray(item)
      ? node(t, `${path}[${index}]`, itemLabel(t, item, index), item)
      : valueNode(t, `${path}[${index}]`, String(index), item, isSecretItem(value, index))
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

/** Keeps rows whose key or value contains the query, with the groups that lead to them. A covered value never matches. */
export const filterInspectTree = (nodes: InspectNode[], query: string, secretsShown = false): InspectNode[] => {
  const needle = query.trim().toLocaleLowerCase()
  if (!needle) return nodes
  return nodes.flatMap(item => {
    if (item.key.toLocaleLowerCase().includes(needle)) return [item]
    if (item.kind === 'value') {
      const searchable = !item.withheld && (secretsShown || !item.secret)
      return searchable && item.text.toLocaleLowerCase().includes(needle) ? [item] : []
    }
    const children = filterInspectTree(item.children, needle, secretsShown)
    return children.length ? [{ ...item, children }] : []
  })
}

export const hasInspectSecrets = (nodes: InspectNode[]): boolean =>
  nodes.some(item => (item.kind === 'value' ? item.secret : hasInspectSecrets(item.children)))

/** The document with a mask in place of its secrets, for showing it as JSON. */
export const maskInspect = (value: unknown, key = ''): unknown => {
  if (typeof value === 'string') return maskVariable(key, value)
  if (Array.isArray(value))
    return value.map((item: unknown, index) => {
      if (typeof item !== 'string') return maskInspect(item)
      const previous: unknown = value[index - 1]
      if (typeof previous === 'string' && followsSecretOption(previous, item)) return secretMask
      const [, name, assigned] = assignment.exec(item) ?? []
      return name && assigned ? `${name}=${maskVariable(name, assigned)}` : maskSecrets(item)
    })
  if (!isRecord(value)) return value
  return Object.fromEntries(Object.entries(value).map(([name, child]) => [name, maskInspect(child, name)]))
}

export const countInspectValues = (nodes: InspectNode[]): number =>
  nodes.reduce((total, item) => total + (item.kind === 'value' ? 1 : countInspectValues(item.children)), 0)

export const inspectGroups = (nodes: InspectNode[], depth = 0): { path: string; depth: number }[] =>
  nodes.flatMap(item =>
    item.kind === 'group' ? [{ path: item.path, depth }, ...inspectGroups(item.children, depth + 1)] : []
  )
