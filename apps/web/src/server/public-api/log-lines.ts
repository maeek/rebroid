import 'server-only'
import { z } from 'zod'
import { hasText, searchFilter } from './list-page'

/** As many as a search of a log looks through, which is all that is read of the log of a device or a container. */
export const searchedLines = 1_000

/** How every operation with a log is asked for less of it. */
export const logLinesQuery = {
  lines: z.coerce
    .number()
    .int()
    .min(1)
    .max(searchedLines)
    .default(50)
    .describe('How many lines to answer with, the newest ones.'),
  search: searchFilter('Only lines with this text. Looks through the last 1,000 lines.')
}

type Wanted = { lines: number; search?: string }

/** How many lines to read for an answer, which are more when some are left out. */
export const linesToRead = ({ lines }: Wanted, isFiltered: boolean) => (isFiltered ? searchedLines : lines)

/** The newest lines that are wanted. A log is read with its oldest line first. */
export const newestLines = <Line>(log: readonly Line[], { lines, search }: Wanted, textOf: (line: Line) => string) =>
  log.filter(line => hasText(search, textOf(line))).slice(-lines)

/** The same for a log that is one text. */
export const newestText = (log: string, wanted: Wanted, keep: (line: string) => boolean = () => true) =>
  newestLines(log.trimEnd().split('\n').filter(keep), wanted, line => line).join('\n')
