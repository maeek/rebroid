import { useTranslations } from 'next-intl'
import { SelectField } from '../shared/action-fields'
import { numberInputValue, stringInputValue } from '../shared/input-values'
import { pointPercent, screenPoint } from '../shared/screen-point'
import { ScreenPointFields } from '../shared/screen-point-fields'
import type { AutomationActionDefinition, AutomationActionEditorProps } from '../automation-action-definition'

const buttons = ['left', 'right', 'middle'] as const
const clickNames = ['single', 'double', 'triple'] as const
const defaultButton = 'left'

const clickName = (clicks: number) => clickNames.find((_, index) => index + 1 === clicks)

function MouseClickEditor({ input, patchInput }: Pick<AutomationActionEditorProps, 'input' | 'patchInput'>) {
  const t = useTranslations('automationActions.mouseClick')
  const tFields = useTranslations('automationActions.fields')
  const clicks = numberInputValue(input, 'clicks', 1)
  return (
    <ScreenPointFields
      input={input}
      patchInput={patchInput}
      shape='desktop'
    >
      <div className='grid grid-cols-[repeat(auto-fit,minmax(min(10rem,100%),1fr))] gap-3'>
        <SelectField
          field='button'
          label={t('button')}
          value={stringInputValue(input, 'button', defaultButton)}
          options={buttons.map(value => ({ value, label: t(value) }))}
          onChange={button => patchInput({ button })}
        />
        <SelectField
          field='clicks'
          label={t('clicks')}
          value={String(clicks)}
          options={clickNames.map((name, index) => ({ value: String(index + 1), label: t(name) }))}
          error={clickName(clicks) ? undefined : tFields('outOfRangeBoth', { min: 1, max: clickNames.length })}
          onChange={value => patchInput({ clicks: Number(value) })}
        />
      </div>
    </ScreenPointFields>
  )
}

export const mouseClickAction: AutomationActionDefinition = {
  uses: 'mouse.click',
  category: 'Desktop',
  iconKey: 'click',
  defaultInput: () => ({ x: 0.5, y: 0.5, button: defaultButton, clicks: 1 }),
  normalizeInput: input => ({
    ...screenPoint(input),
    button: stringInputValue(input, 'button', defaultButton),
    clicks: numberInputValue(input, 'clicks', 1)
  }),
  summaryIsComplete: true,
  /** Says the button and the number of clicks only where they are not the usual ones. */
  summary: (input, t) => {
    const button = buttons.find(value => value === input.button)
    const clicks = clickName(numberInputValue(input, 'clicks', 1))
    return [
      button && button !== defaultButton ? t(`mouseClick.${button}`) : '',
      clicks && clicks !== 'single' ? t(`mouseClick.${clicks}`) : '',
      t('tapNormalized.summary', pointPercent(screenPoint(input)))
    ]
      .filter(Boolean)
      .join(' · ')
  },
  renderEditor: ({ input, patchInput }) => (
    <MouseClickEditor
      input={input}
      patchInput={patchInput}
    />
  )
}
