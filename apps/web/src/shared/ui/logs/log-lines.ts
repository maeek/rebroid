import { parseLogLine, parseLogOutput, type LogSegment } from './ansi-log-output'

export type LogStream = 'stdout' | 'stderr'

/** A line that arrives with its stream and the time the source recorded it. */
export type LogsConsoleLine = { text: string; stream?: LogStream; timestamp?: string | null }

export type ConsoleLine = {
  /** Position in the full log, kept when filters hide other lines. */
  number: number
  segments: LogSegment[]
  text: string
  stream?: LogStream
  timestamp: string | null
}

const plainText = (segments: LogSegment[]) => segments.map(segment => segment.content).join('')

export const toConsoleLines = (log?: { output?: string; entries?: LogsConsoleLine[] }): ConsoleLine[] => {
  if (log?.entries) {
    return log.entries.map((entry, index) => {
      const segments = parseLogLine(entry.text)
      return {
        number: index + 1,
        segments,
        text: plainText(segments),
        stream: entry.stream,
        timestamp: entry.timestamp ?? null
      }
    })
  }
  return parseLogOutput(log?.output ?? '').lines.map((segments, index) => ({
    number: index + 1,
    segments,
    text: plainText(segments),
    timestamp: null
  }))
}

const pad = (value: number, length = 2) => String(value).padStart(length, '0')

/** Local time with milliseconds, and the date only when it is not the reference day. */
export const formatLogTime = (timestamp: string, reference: Date) => {
  const date = new Date(timestamp)
  if (Number.isNaN(date.getTime())) return timestamp
  const clock = `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  const time = `${clock}.${pad(date.getMilliseconds(), 3)}`
  if (date.toDateString() === reference.toDateString()) return time
  return `${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} ${time}`
}

export const lineToText = (line: ConsoleLine, timestamps: boolean) =>
  timestamps && line.timestamp ? `${line.timestamp} ${line.text}` : line.text
