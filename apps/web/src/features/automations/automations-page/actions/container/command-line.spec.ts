import { describe, expect, it } from 'vitest'
import { formatCommandLine, parseCommandLine } from './command-line'

const complete = (command: string[]) => ({ command, complete: true })

describe('parseCommandLine', () => {
  it.each<[string, string[]]>([
    ['', []],
    ['  \n ', []],
    ['pg_dump  -U postgres\tshop\n', ['pg_dump', '-U', 'postgres', 'shop']],
    [`sh -c 'echo "$HOME"; ls *.log | wc -l'`, ['sh', '-c', 'echo "$HOME"; ls *.log | wc -l']],
    ['echo $HOME *.log | wc > out && $(id)', ['echo', '$HOME', '*.log', '|', 'wc', '>', 'out', '&&', '$(id)']],
    [String.raw`echo "a \"b\" \\ \n"`, ['echo', String.raw`a "b" \ \n`]],
    [String.raw`echo 'a\b' c\ d \'`, ['echo', String.raw`a\b`, 'c d', "'"]],
    [`echo --name="My shop"'s' ''`, ['echo', '--name=My shops', '']],
    ['echo "two\nlines"', ['echo', 'two\nlines']]
  ])('splits %j', (line, command) => {
    expect(parseCommandLine(line)).toEqual(complete(command))
  })

  it.each([`echo "a`, "echo 'a", 'echo a\\', `echo "a\\`])('does not guess how %j ends', line => {
    expect(parseCommandLine(line).complete).toBe(false)
  })
})

it('writes a line that reads as the same command', () => {
  const command = ['sh', '', ' ', 'a b', "it's", '"', '\\', `'"\\`, 'line\nbreak', '$HOME', 'zażółć', '--x=1', "\\'"]
  expect(parseCommandLine(formatCommandLine(command))).toEqual(complete(command))
  expect(formatCommandLine(['pg_dump', '-U', 'postgres', 'my shop'])).toBe("pg_dump -U postgres 'my shop'")
})
