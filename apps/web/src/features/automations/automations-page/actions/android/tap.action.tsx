import { useTranslations } from 'next-intl'
import { NumberField } from '../shared/action-fields'
import { numberInputValue } from '../shared/input-values'
import type { AutomationActionDefinition, AutomationActionEditorProps } from '../automation-action-definition'

function TapEditor({ input, patchInput }: Pick<AutomationActionEditorProps, 'input' | 'patchInput'>) {
  const t = useTranslations('automationActions')
  return (
    <div className='grid gap-4'>
      <p className='text-sm text-foreground-muted'>{t('fields.fromTopLeft')}</p>
      <div className='grid grid-cols-2 gap-3'>
        {(
          [
            ['x', t('pixels.x'), 100],
            ['y', t('pixels.y'), 100]
          ] as const
        ).map(([field, label, fallback]) => (
          <NumberField
            key={field}
            field={field}
            label={label}
            suffix='px'
            step={1}
            min={0}
            value={numberInputValue(input, field, fallback)}
            onChange={value => patchInput({ [field]: value })}
          />
        ))}
      </div>
    </div>
  )
}

export const tapAction: AutomationActionDefinition = {
  uses: 'android.tap',
  category: 'Touch',
  iconKey: 'click',
  defaultInput: () => ({ x: 100, y: 100 }),
  normalizeInput: input => ({
    x: numberInputValue(input, 'x', 100),
    y: numberInputValue(input, 'y', 100)
  }),
  summary: (input, t) =>
    t('pixels.point', { x: numberInputValue(input, 'x', 100), y: numberInputValue(input, 'y', 100) }),
  renderEditor: ({ input, patchInput }) => (
    <TapEditor
      input={input}
      patchInput={patchInput}
    />
  )
}
