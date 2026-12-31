import { describe, expect, it } from 'vitest'
import { accessRulesSchema, defaultAccessRules, listsShellCommand, normalizeAccessRules } from './access-rules'

describe('listed commands', () => {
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
})

it('has valid defaults, and falls back for each damaged value alone', () => {
  expect(accessRulesSchema.parse(defaultAccessRules)).toEqual(defaultAccessRules)
  expect(normalizeAccessRules(null)).toEqual(defaultAccessRules)
  expect(normalizeAccessRules({ shell: 'any', dockerContainers: 'yes', androidCommands: ['ls; reboot'] })).toEqual({
    ...defaultAccessRules,
    shell: 'any'
  })
})
