import { actionInputBinding } from '@rebroid/core/automation/command-registry'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { NumberField } from '../shared/action-fields'
import { numberInputValue } from '../shared/input-values'
import { GesturePreview } from './gesture-preview'
import type { AutomationActionDefinition, AutomationActionEditorProps } from '../automation-action-definition'

const unitValue = (input: Record<string, unknown>, key: string) => numberInputValue(input, key, 0.5)

function TapNormalizedEditor({ input, patchInput }: Pick<AutomationActionEditorProps, 'input' | 'patchInput'>) {
  const t = useTranslations('automationActions.tapNormalized')
  const point = { x: unitValue(input, 'x'), y: unitValue(input, 'y') }
  const linked = actionInputBinding(input.x) || actionInputBinding(input.y)
  return (
    <div className='grid min-w-0 gap-3 sm:grid-cols-[minmax(0,1fr)_9rem]'>
      <div className='grid content-start gap-3'>
        <div className='grid grid-cols-2 gap-3'>
          {(['x', 'y'] as const).map(axis => (
            <NumberField
              key={axis}
              field={axis}
              label={axis === 'x' ? t('across') : t('down')}
              suffix='%'
              min={0}
              max={100}
              step='any'
              value={Number((point[axis] * 100).toPrecision(12))}
              onChange={value => patchInput({ [axis]: value / 100 })}
            />
          ))}
        </div>
        {!linked ? (
          <Button
            type='button'
            variant='secondary'
            size='sm'
            className='justify-self-start'
            onClick={() => patchInput({ x: 0.5, y: 0.5 })}
          >
            {t('center')}
          </Button>
        ) : null}
      </div>
      {linked ? null : <GesturePreview start={point} />}
    </div>
  )
}

export const tapNormalizedAction: AutomationActionDefinition = {
  uses: 'android.tapNormalized',
  category: 'Touch',
  iconKey: 'click',
  defaultInput: () => ({ x: 0.5, y: 0.5 }),
  normalizeInput: input => ({
    x: unitValue(input, 'x'),
    y: unitValue(input, 'y')
  }),
  summary: (input, t) =>
    t('tapNormalized.summary', {
      x: Number((unitValue(input, 'x') * 100).toPrecision(12)),
      y: Number((unitValue(input, 'y') * 100).toPrecision(12))
    }),
  renderEditor: ({ input, patchInput }) => (
    <TapNormalizedEditor
      input={input}
      patchInput={patchInput}
    />
  )
}
