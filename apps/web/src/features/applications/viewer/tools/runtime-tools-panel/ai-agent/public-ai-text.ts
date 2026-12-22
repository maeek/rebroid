import { cutText } from '@rebroid/core/text/cut-text'

const fencedJsonPattern = /^```(?:json)?\s*([\s\S]*?)\s*```$/i
const publicPlanLabelIds = new Map<string, PublicPlanLabelId>([
  ['current screen', 'currentScreen'],
  ['goal', 'goal'],
  ['next move', 'nextMove'],
  ['next moves', 'nextMoves'],
  ['first action', 'firstAction'],
  ['first action attempted', 'firstActionAttempted'],
  ['attempted', 'attempted'],
  ['result', 'result'],
  ['reason', 'reason'],
  ['remaining', 'remaining'],
  ['blocked', 'blocked'],
  ['blocker', 'blocker'],
  ['replan', 'replan'],
  ['replan if', 'replanIf']
])

/** The heading for a plan label that the assistant wrote in English, in the active language. */
export type PublicPlanLabel = (id: PublicPlanLabelId) => string
type PublicPlanLabelId =
  | 'currentScreen'
  | 'goal'
  | 'nextMove'
  | 'nextMoves'
  | 'firstAction'
  | 'firstActionAttempted'
  | 'attempted'
  | 'result'
  | 'reason'
  | 'remaining'
  | 'blocked'
  | 'blocker'
  | 'replan'
  | 'replanIf'

/** The English headings, used when no translator is passed. */
const englishPlanLabels: Record<PublicPlanLabelId, string> = {
  currentScreen: 'Current screen',
  goal: 'Goal',
  nextMove: 'Next move',
  nextMoves: 'Next moves',
  firstAction: 'First action',
  firstActionAttempted: 'First action attempted',
  attempted: 'Attempted',
  result: 'Result',
  reason: 'Reason',
  remaining: 'Remaining',
  blocked: 'Blocked',
  blocker: 'Blocker',
  replan: 'Replan',
  replanIf: 'Replan if'
}

export const normalizePublicAiText = (
  text: string,
  maxLength = 4_000,
  planLabel: PublicPlanLabel = id => englishPlanLabels[id]
) => {
  const trimmed = text.trim()
  if (!trimmed) return ''

  const parsed = parsePublicJsonText(trimmed)
  if (parsed !== null) {
    const markdown = publicJsonToMarkdown(parsed)
    if (markdown) return truncate(markdown, maxLength)
  }

  const lineMarkdown = jsonLinesToMarkdown(trimmed)
  if (lineMarkdown) return truncate(lineMarkdown, maxLength)

  const planMarkdown = publicPlanLinesToMarkdown(trimmed, planLabel)
  if (planMarkdown) return truncate(planMarkdown, maxLength)

  return truncate(trimmed, maxLength)
}

const parsePublicJsonText = (text: string) => {
  const fenced = text.match(fencedJsonPattern)
  const candidate = fenced?.[1]?.trim() ?? text
  if (!looksLikeJson(candidate)) return null
  try {
    return JSON.parse(candidate) as unknown
  } catch {
    return null
  }
}

const jsonLinesToMarkdown = (text: string) => {
  const lines = text
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
  if (lines.length < 2 || !lines.every(looksLikeJson)) return ''

  const sections = lines.flatMap(line => {
    const parsed = parsePublicJsonText(line)
    const markdown = parsed === null ? '' : publicJsonToMarkdown(parsed)
    return markdown ? [markdown] : []
  })
  return sections.length === lines.length ? sections.join('\n\n') : ''
}

const looksLikeJson = (text: string) => {
  const trimmed = text.trim()
  return (trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))
}

const publicPlanLinesToMarkdown = (text: string, planLabel: PublicPlanLabel) => {
  const lines = text
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
  if (lines.length < 2) return ''

  let recognized = 0
  const itemText = lines.map(line => {
    const parsed = parsePlanLine(line, planLabel)
    if (!parsed) return line
    recognized += 1
    return `- **${parsed.label}:** ${parsed.value}`
  })

  if (recognized < 2) return ''
  return itemText.join('\n')
}

const parsePlanLine = (line: string, planLabel: PublicPlanLabel) => {
  const candidate = line.replace(/^[-*]\s+/, '').trim()
  const boldMatch =
    candidate.match(/^\*\*([^*:\n]{2,48})\*\*:\s*(.+)$/) ?? candidate.match(/^\*\*([^*:\n]{2,48}):\*\*\s*(.+)$/)
  const plainMatch = candidate.match(/^([A-Za-z][A-Za-z /_-]{1,48}):\s*(.+)$/)
  const label = (boldMatch?.[1] ?? plainMatch?.[1] ?? '').trim()
  const value = (boldMatch?.[2] ?? plainMatch?.[2] ?? '').trim()
  if (!label || !value) return null

  const id = publicPlanLabelIds.get(normalizeLabel(label))
  if (!id) return null
  return { label: planLabel(id), value }
}

const normalizeLabel = (label: string) => label.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase()

const publicJsonToMarkdown = (value: unknown): string => {
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value)
  }
  if (Array.isArray(value)) {
    return value
      .flatMap(item => {
        const itemText = jsonValueText(item)
        return itemText ? [`- ${itemText}`] : []
      })
      .join('\n')
  }
  if (value && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>)
      .flatMap(([key, item]) => {
        const itemText = jsonValueText(item)
        return itemText ? [`- **${humanizeKey(key)}:** ${itemText}`] : []
      })
      .join('\n')
  }
  return ''
}

const jsonValueText = (value: unknown): string => {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value)
  }
  if (Array.isArray(value)) {
    return value.map(jsonValueText).filter(Boolean).join('; ')
  }
  if (typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>)
      .flatMap(([key, item]) => {
        const itemText = jsonValueText(item)
        return itemText ? [`${humanizeKey(key)}: ${itemText}`] : []
      })
      .join('; ')
  }
  return ''
}

const humanizeKey = (key: string) =>
  key
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .trim()
    .replace(/^./, char => char.toUpperCase())

const truncate = (value: string, maxLength: number) =>
  value.length > maxLength ? `${cutText(value, Math.max(0, maxLength - 1))}…` : value
