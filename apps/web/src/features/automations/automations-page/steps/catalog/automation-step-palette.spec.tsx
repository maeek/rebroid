import { renderHook } from '@testing-library/react'
import { expect, it } from 'vitest'
import { withIntl } from '@/test/intl-provider'
import { WorkflowMachineTypeContext } from '../shared/workflow-machine-type'
import { useStepPaletteGroups } from './automation-step-palette'
import type { AutomationCommand } from '@/shared/contracts/automation'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'
import type { TargetCapability } from '@rebroid/core/automation/target-capabilities'

const command = (uses: string, needs: TargetCapability[] = [], on?: AutomationCommand['on']): AutomationCommand => ({
  uses,
  label: uses,
  description: '',
  requiredPermissions: [],
  administratorOnly: false,
  needs,
  on,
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

it('says what a step does to a container, and falls back to the general text', () => {
  const commands = [
    command('machine.shutdown', [], { container: { description: 'Stops it.', losesData: true } }),
    command('debug.log')
  ]
  const descriptions = (type: WorkflowMachineType) =>
    groups(commands, type).flatMap(({ items }) =>
      items.filter(({ choice }) => choice.includes('.')).map(({ description }) => description)
    )
  const log = 'Records a message in the run step results.'
  expect(descriptions('docker')).toEqual([
    'Stops the container. The engine ends it by force when its stop time runs out. A container that is set to be removed when it is off is deleted.',
    log
  ])
  expect(descriptions('virtual-machine')).toEqual([
    'Asks the guest to shut down and does not wait until the machine is off.',
    log
  ])
})
