import { SelectField } from '../shared/action-fields'
import type { AutomationActionDefinition } from '../automation-action-definition'

const restrictionsValue = (enabled: unknown) => {
  if (typeof enabled !== 'boolean') return ''
  return enabled ? 'enabled' : 'disabled'
}

export const setRestrictionsAction: AutomationActionDefinition = {
  uses: 'container.network.setRestrictions',
  category: 'Network',
  iconKey: 'shield',
  defaultInput: () => ({}),
  summary: input => {
    if (typeof input.enabled !== 'boolean') return 'Choose a network policy'
    return input.enabled ? 'Enable restrictions' : 'Disable restrictions'
  },
  renderEditor: ({ input, patchInput }) => (
    <SelectField
      field='enabled'
      label='Restrictions'
      value={restrictionsValue(input.enabled)}
      options={[
        { value: 'enabled', label: 'Enable restrictions' },
        { value: 'disabled', label: 'Disable restrictions' }
      ]}
      onChange={value => patchInput({ enabled: value === 'enabled' })}
    />
  )
}
