import { describe, expect, it } from 'vitest'
import {
  accessRulesSchema,
  allowingEntry,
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

  it('names the entry that already allows a command', () => {
    expect(allowingEntry('pm  list packages', ['ls', 'pm list'])).toBe('pm list')
    expect(allowingEntry('pm', ['pm list'])).toBeUndefined()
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

it('keeps what was decided about each action, and has the default for one that is new or damaged', () => {
  const { assistantActions } = normalizeAccessRules({
    assistantActions: { stopMachines: false, useFiles: 'no', somethingElse: false }
  })
  expect(assistantActions).toEqual({ ...defaultAccessRules.assistantActions, stopMachines: false })
})
