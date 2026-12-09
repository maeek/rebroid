import type { LogSegment } from './ansi-log-output'

export type LogMatch = { line: number; start: number; end: number }

/** At most this many matches are highlighted, so a one-letter search stays responsive. */
export const maxLogMatches = 2_000

const lineText = (line: LogSegment[]) => line.map(segment => segment.content).join('')

/** Case-insensitive plain-text matches, in reading order. */
export const findLogMatches = (lines: LogSegment[][], query: string): LogMatch[] => {
  const needle = query.toLocaleLowerCase()
  if (!needle) return []
  const matches: LogMatch[] = []
  for (let line = 0; line < lines.length && matches.length < maxLogMatches; line += 1) {
    const haystack = lineText(lines[line]).toLocaleLowerCase()
    let start = haystack.indexOf(needle)
    while (start !== -1 && matches.length < maxLogMatches) {
      matches.push({ line, start, end: start + needle.length })
      start = haystack.indexOf(needle, start + needle.length)
    }
  }
  return matches
}

export type HighlightedPiece = LogSegment & { match?: 'current' | 'other' }

/** Cuts a line's styled segments at match boundaries so matches can be marked without losing colour. */
export const highlightLine = (
  line: LogSegment[],
  ranges: { start: number; end: number; current: boolean }[]
): HighlightedPiece[] => {
  if (ranges.length === 0) return line
  const pieces: HighlightedPiece[] = []
  let offset = 0
  for (const segment of line) {
    const segmentEnd = offset + segment.content.length
    let cursor = offset
    for (const range of ranges) {
      if (range.end <= cursor || range.start >= segmentEnd) continue
      const from = Math.max(range.start, cursor)
      const to = Math.min(range.end, segmentEnd)
      if (from > cursor) pieces.push({ ...segment, content: segment.content.slice(cursor - offset, from - offset) })
      pieces.push({
        ...segment,
        content: segment.content.slice(from - offset, to - offset),
        match: range.current ? 'current' : 'other'
      })
      cursor = to
    }
    if (cursor < segmentEnd) pieces.push({ ...segment, content: segment.content.slice(cursor - offset) })
    offset = segmentEnd
  }
  return pieces
}
