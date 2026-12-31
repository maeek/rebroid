import { expect, it } from 'vitest'
import { formatCommandLine, parseCommandLine } from './command-line'

const complete = (command: string[]) => ({ command, complete: true })

it('writes a line that reads as the same command', () => {
  const command = ['sh', '', ' ', 'a b', "it's", '"', '\\', `'"\\`, 'line\nbreak', '$HOME', 'zażółć', '--x=1', "\\'"]
  expect(parseCommandLine(formatCommandLine(command))).toEqual(complete(command))
  expect(formatCommandLine(['pg_dump', '-U', 'postgres', 'my shop'])).toBe("pg_dump -U postgres 'my shop'")
})
