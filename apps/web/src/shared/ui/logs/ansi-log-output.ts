import type { CSSProperties } from 'react'
import Anser from 'anser'

// Keep control strings and cursor commands out of both the display and the clipboard.
const terminalControls = new RegExp(
  [
    String.raw`\r\n?`,
    String.raw`(?:\u001b\[|\u009b)[0-?]*[ -/]*[@-~]`,
    String.raw`(?:\u001b[\]PX^_]|[\u0090\u0098\u009d-\u009f])[^\u0007\u001b\u009c]*(?:\u0007|\u001b\\|\u009c)?`,
    String.raw`\u001b(?:[ -/]*[@-Z\\-_])?`,
    String.raw`[\u0000-\u0008\u000b-\u000c\u000e-\u001a\u001c-\u001f\u007f-\u009f]`
  ].join('|'),
  'g'
)
// eslint-disable-next-line no-control-regex
const sgr = /^(?:\u001b\[|\u009b)\d{0,3}(?:;\d{0,3}){0,7}m$/
const maxStyleChanges = 1024

export type LogSegment = { content: string; style?: CSSProperties }
export type ParsedLog = { text: string; lines: LogSegment[][] }

const segmentStyle = ({ fg, bg, decorations }: Pick<Anser.AnserJsonEntry, 'fg' | 'bg' | 'decorations'>) => {
  const style: CSSProperties = {
    color: fg ? `rgb(${fg})` : undefined,
    backgroundColor: bg ? `rgb(${bg})` : undefined,
    fontWeight: decorations.includes('bold') ? 'bold' : undefined,
    fontStyle: decorations.includes('italic') ? 'italic' : undefined,
    textDecorationLine:
      [decorations.includes('underline') && 'underline', decorations.includes('strikethrough') && 'line-through']
        .filter(Boolean)
        .join(' ') || undefined
  }
  return Object.values(style).some(Boolean) ? style : undefined
}

/** Splits styled segments into lines so each line can be numbered and searched on its own. */
const toLines = (segments: LogSegment[]) => {
  const lines: LogSegment[][] = [[]]
  for (const segment of segments) {
    segment.content.split('\n').forEach((content, index) => {
      if (index > 0) lines.push([])
      if (content) lines[lines.length - 1].push(segment.style ? { content, style: segment.style } : { content })
    })
  }
  // A trailing newline ends the last line rather than starting an empty one.
  if (lines.length > 1 && lines[lines.length - 1].length === 0) lines.pop()
  return lines
}

/** Removes terminal controls and keeps bounded ANSI colours as inline styles, split into lines. */
export const parseLogOutput = (output: string): ParsedLog => {
  let styleChanges = 0
  const text = output.replace(terminalControls, control => {
    if (control.startsWith('\r')) return '\n'
    // Bound the work Anser and React spend on styles in a dense log tail.
    if (sgr.test(control)) {
      styleChanges += 1
      if (styleChanges <= maxStyleChanges) return control.replace('\u009b', '\u001b[')
      if (styleChanges === maxStyleChanges + 1) return '\u001b[0m'
    }
    return ''
  })
  if (!text) return { text, lines: [] }
  if (styleChanges === 0) return { text, lines: toLines([{ content: text }]) }

  const segments = Anser.ansiToJson(text, { remove_empty: true })
  return {
    text: segments.map(segment => segment.content).join(''),
    lines: toLines(
      segments.map(segment =>
        segment.was_processed
          ? { content: segment.content, style: segmentStyle(segment) }
          : { content: segment.content }
      )
    )
  }
}

/** Parses one log line on its own, for logs that arrive already split into lines. */
export const parseLogLine = (line: string): LogSegment[] => parseLogOutput(line).lines.flat()
