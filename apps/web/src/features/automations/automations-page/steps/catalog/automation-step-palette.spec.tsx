import { renderHook } from '@testing-library/react'
import { expect, it } from 'vitest'
import { withIntl } from '@/test/intl-provider'
import { useStepPaletteGroups } from './automation-step-palette'
import type { AutomationCommand } from '@/shared/contracts/automation'

const command = (uses: string, notOffered = false): AutomationCommand => ({
  uses,
  label: uses,
  description: '',
  requiredPermissions: [],
  administratorOnly: false,
  needs: [],
  notOffered,
  inputSchema: {},
  outputs: [],
  editor: { inputDefaults: {}, inputFieldOrder: [], yamlSnippetFields: [] }
})

const groups = (commands: AutomationCommand[]) =>
  renderHook(() => useStepPaletteGroups(commands), { wrapper: withIntl('en') }).result.current

it('groups the power steps, and leaves out a group with nothing to offer', () => {
  const power = (notOffered: boolean) =>
    groups([command('machine.forceOff', notOffered), command('machine.start', notOffered), command('debug.log')]).find(
      ({ group }) => group === 'Power'
    )
  expect(power(false)?.items.map(({ label }) => label)).toEqual(['Start machine', 'Force off machine'])
  expect(power(true)).toBeUndefined()
})
