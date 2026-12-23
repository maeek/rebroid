import { pointPercent, screenPoint } from '../shared/screen-point'
import { ScreenPointFields } from '../shared/screen-point-fields'
import type { AutomationActionDefinition } from '../automation-action-definition'

export const tapNormalizedAction: AutomationActionDefinition = {
  uses: 'screen.tap',
  category: 'Touch',
  iconKey: 'click',
  defaultInput: () => ({ x: 0.5, y: 0.5 }),
  normalizeInput: screenPoint,
  summary: (input, t) => t('tapNormalized.summary', pointPercent(screenPoint(input))),
  renderEditor: ({ input, patchInput }) => (
    <ScreenPointFields
      input={input}
      patchInput={patchInput}
    />
  )
}
