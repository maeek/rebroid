import { renderHook } from '@testing-library/react'
import { expect, it } from 'vitest'
import { withIntl } from '@/test/intl-provider'
import { WorkflowMachineTypeContext } from '../shared/workflow-machine-type'
import { useStepPaletteGroups } from './automation-step-palette'
import type { AutomationCommand } from '@/shared/contracts/automation'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

const command = (uses: string, needs: string[] = []): AutomationCommand => ({
  uses,
  label: uses,
  description: '',
  requiredPermissions: [],
  administratorOnly: false,
  needs,
  inputSchema: {},
  outputs: [],
  editor: { inputDefaults: {}, inputFieldOrder: [], yamlSnippetFields: [] }
})

const Intl = withIntl('en')
const groups = (commands: AutomationCommand[], type: WorkflowMachineType | null) =>
  renderHook(() => useStepPaletteGroups(commands), {
    wrapper: ({ children }) => (
      <Intl>
        <WorkflowMachineTypeContext.Provider value={type}>{children}</WorkflowMachineTypeContext.Provider>
      </Intl>
    )
  }).result.current

it('groups the power steps, and leaves them out of a workflow for another type of machine', () => {
  const commands = [command('machine.forceOff', ['stop']), command('machine.start', ['start']), command('debug.log')]
  const power = (type: WorkflowMachineType | null) => groups(commands, type).find(({ group }) => group === 'Power')
  expect(power('virtual-machine')?.items.map(({ label }) => label)).toEqual(['Start machine', 'Force off machine'])
  expect(power(null)?.items).toHaveLength(2)
  expect(power('android')).toBeUndefined()
  expect(groups(commands, 'android').flatMap(({ items }) => items.map(({ choice }) => choice))).toContain('debug.log')
})
