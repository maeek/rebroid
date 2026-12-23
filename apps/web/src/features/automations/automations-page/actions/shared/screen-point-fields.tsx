import type { ComponentProps, ReactNode } from 'react'
import { actionInputBinding } from '@rebroid/core/automation/command-registry'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { NumberField } from './action-fields'
import { GesturePreview } from './gesture-preview'
import { pointPercent, screenPoint } from './screen-point'
import type { AutomationActionEditorProps } from '../automation-action-definition'

/** The point a step acts on, with a picture of it. A value from an earlier step is unknown, so it has no picture. */
export function ScreenPointFields({
  input,
  patchInput,
  shape,
  children
}: Pick<AutomationActionEditorProps, 'input' | 'patchInput'> &
  Pick<ComponentProps<typeof GesturePreview>, 'shape'> & {
    /** More fields under the point, beside the picture. */
    children?: ReactNode
  }) {
  const t = useTranslations('automationActions.tapNormalized')
  const point = screenPoint(input)
  const percent = pointPercent(point)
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
              value={percent[axis]}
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
        {children}
      </div>
      {linked ? null : (
        <GesturePreview
          start={point}
          shape={shape}
        />
      )}
    </div>
  )
}
