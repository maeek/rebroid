import { hasActionInputBinding } from '@rebroid/core/automation/command-registry'
import { useTranslations } from 'next-intl'
import { NumberField, SelectField } from '../shared/action-fields'
import { AdvancedActionFields } from '../shared/advanced-action-fields'
import { numberInputValue, stringInputValue } from '../shared/input-values'
import { pointPercent, screenPoint } from '../shared/screen-point'
import { ScreenPointFields } from '../shared/screen-point-fields'
import type {
  AutomationActionDefinition,
  AutomationActionEditorProps,
  AutomationActionTranslator
} from '../automation-action-definition'

const defaultDirection = 'down'
const defaultNotches = 3

/** The pointer rests in the middle of the screen unless the step says where. */
const positionText = (input: Record<string, unknown>, t: AutomationActionTranslator) => {
  const point = screenPoint(input)
  return point.x === 0.5 && point.y === 0.5 ? '' : t('tapNormalized.summary', pointPercent(point))
}

function MouseScrollEditor({ input, patchInput }: Pick<AutomationActionEditorProps, 'input' | 'patchInput'>) {
  const t = useTranslations('automationActions')
  const linked = hasActionInputBinding(input.x) || hasActionInputBinding(input.y)
  return (
    <div className='grid gap-3'>
      <div className='grid grid-cols-[repeat(auto-fit,minmax(min(10rem,100%),1fr))] gap-3'>
        <SelectField
          field='direction'
          label={t('mouseScroll.direction')}
          value={stringInputValue(input, 'direction', defaultDirection)}
          options={(['down', 'up'] as const).map(value => ({ value, label: t(`mouseScroll.${value}`) }))}
          onChange={direction => patchInput({ direction })}
        />
        <NumberField
          field='notches'
          label={t('mouseScroll.notches')}
          min={1}
          max={100}
          step={1}
          value={numberInputValue(input, 'notches', defaultNotches)}
          onChange={notches => patchInput({ notches })}
        />
      </div>
      <AdvancedActionFields
        label={t('mouseScroll.position')}
        summary={linked ? undefined : positionText(input, t) || t('tapNormalized.center')}
        open={linked}
      >
        <ScreenPointFields
          input={input}
          patchInput={patchInput}
          shape='desktop'
        />
      </AdvancedActionFields>
    </div>
  )
}

export const mouseScrollAction: AutomationActionDefinition = {
  uses: 'mouse.scroll',
  category: 'Desktop',
  iconKey: 'mouse',
  defaultInput: () => ({ direction: defaultDirection, notches: defaultNotches, x: 0.5, y: 0.5 }),
  normalizeInput: input => ({
    direction: stringInputValue(input, 'direction', defaultDirection),
    notches: numberInputValue(input, 'notches', defaultNotches),
    ...screenPoint(input)
  }),
  summaryIsComplete: true,
  summary: (input, t) =>
    [
      t('mouseScroll.summary', {
        direction: stringInputValue(input, 'direction', defaultDirection),
        notches: numberInputValue(input, 'notches', defaultNotches)
      }),
      positionText(input, t)
    ]
      .filter(Boolean)
      .join(' · '),
  renderEditor: ({ input, patchInput }) => (
    <MouseScrollEditor
      input={input}
      patchInput={patchInput}
    />
  )
}
