import { describe, expect, it } from 'vitest'
import {
  accessRulesSchema,
  commandLines,
  defaultAccessRules,
  listsProgram,
  listsShellCommand,
  normalizeAccessRules
} from './access-rules'

describe('listed commands', () => {
  it('allows what begins with the words of an entry', () => {
    const { androidCommands } = defaultAccessRules
    expect(listsShellCommand('pm list packages -3', androidCommands)).toBe(true)
    expect(listsShellCommand('  getprop   ro.build.version.sdk ', androidCommands)).toBe(true)
    expect(listsShellCommand('pm', androidCommands)).toBe(false)
    expect(listsShellCommand('pm uninstall com.shop', androidCommands)).toBe(false)
    expect(listsShellCommand('lsof', androidCommands)).toBe(false)
    expect(listsShellCommand('', androidCommands)).toBe(false)
  })

  it.each([
    'ls; reboot',
    'ls && reboot',
    'ls | sh',
    'ls > /sdcard/x',
    'ls $(reboot)',
    'ls `reboot`',
    'ls\nreboot',
    'ls "a"',
    'ls\0'
  ])('never allows shell syntax: %j', command => {
    expect(listsShellCommand(command, ['ls'])).toBe(false)
  })

  it('compares a program and its arguments as they are', () => {
    expect(listsProgram(['ls', '/data; rm -rf /'], ['ls'])).toBe(true)
    expect(listsProgram(['sh', '-c', 'ls'], ['ls'])).toBe(false)
    expect(listsProgram(['ls -la'], ['ls'])).toBe(false)
    expect(listsProgram([], ['ls'])).toBe(false)
  })

  it('reads one command in each line', () => {
    expect(commandLines(' df \n\npm   list\ndf\n')).toEqual(['df', 'pm list'])
  })
})

it('has valid defaults, and falls back for each damaged value alone', () => {
  expect(accessRulesSchema.parse(defaultAccessRules)).toEqual(defaultAccessRules)
  expect(normalizeAccessRules(null)).toEqual(defaultAccessRules)
  expect(normalizeAccessRules({ shell: 'any', dockerContainers: 'yes', androidCommands: ['ls; reboot'] })).toEqual({
    ...defaultAccessRules,
    shell: 'any'
  })
})
