import { IconArrowDown, IconArrowLeft, IconArrowRight, IconArrowUp } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { NumberField } from '../shared/action-fields'
import { numberInputValue } from '../shared/input-values'
import { GesturePreview, type RelativePoint } from './gesture-preview'
import type { AutomationActionDefinition, AutomationActionEditorProps } from '../automation-action-definition'

const directions = [
  { id: 'up', icon: IconArrowUp, start: { x: 0.5, y: 0.8 }, end: { x: 0.5, y: 0.2 } },
  { id: 'down', icon: IconArrowDown, start: { x: 0.5, y: 0.2 }, end: { x: 0.5, y: 0.8 } },
  { id: 'left', icon: IconArrowLeft, start: { x: 0.8, y: 0.5 }, end: { x: 0.2, y: 0.5 } },
  { id: 'right', icon: IconArrowRight, start: { x: 0.2, y: 0.5 }, end: { x: 0.8, y: 0.5 } }
] as const

const pointValue = (value: unknown, fallback: RelativePoint): RelativePoint => {
  if (!value || typeof value !== 'object') return fallback
  const x: unknown = Reflect.get(value, 'x')
  const y: unknown = Reflect.get(value, 'y')
  return { x: typeof x === 'number' ? x : fallback.x, y: typeof y === 'number' ? y : fallback.y }
}

const readPoints = (input: Record<string, unknown>) => ({
  start: pointValue(input.start, directions[0].start),
  end: pointValue(input.end, directions[0].end)
})

const matchingDirection = (start: RelativePoint, end: RelativePoint) =>
  directions.find(
    direction =>
      direction.start.x === start.x &&
      direction.start.y === start.y &&
      direction.end.x === end.x &&
      direction.end.y === end.y
  )

function SwipeNormalizedEditor({
  input,
  patchInput,
  patchUiState,
  uiState
}: Pick<AutomationActionEditorProps, 'input' | 'patchInput' | 'patchUiState' | 'uiState'>) {
  const t = useTranslations('automationActions')
  const { start, end } = readPoints(input)
  const direction = matchingDirection(start, end)
  const custom = uiState.customSwipe === true || !direction

  return (
    <div className='grid min-w-0 gap-4'>
      <div className='grid min-w-0 gap-3 sm:grid-cols-[minmax(0,1fr)_9rem]'>
        <div className='grid min-w-0 content-start gap-4'>
          <fieldset className='grid min-w-0 gap-2'>
            <legend className='mb-2 text-sm font-medium'>{t('swipeNormalized.fingerDirection')}</legend>
            <div className='flex flex-wrap gap-1'>
              {directions.map(({ id, icon: Icon, start: presetStart, end: presetEnd }) => (
                <Button
                  key={id}
                  type='button'
                  size='sm'
                  variant={!custom && direction?.id === id ? 'secondary' : 'ghost'}
                  aria-pressed={!custom && direction?.id === id}
                  onClick={() => patchInput({ start: presetStart, end: presetEnd }, { customSwipe: false })}
                >
                  <Icon
                    aria-hidden
                    className='size-4'
                  />
                  {t(`swipeNormalized.${id}`)}
                </Button>
              ))}
              <Button
                type='button'
                size='sm'
                variant={custom ? 'secondary' : 'ghost'}
                aria-pressed={custom}
                onClick={() => patchUiState({ customSwipe: true })}
              >
                {t('fields.custom')}
              </Button>
            </div>
          </fieldset>
          <NumberField
            field='durationMs'
            label={t('fields.duration')}
            suffix='ms'
            min={50}
            max={5000}
            step={1}
            value={numberInputValue(input, 'durationMs', 300)}
            onChange={durationMs => patchInput({ durationMs })}
          />
        </div>
        <GesturePreview
          start={start}
          end={end}
        />
      </div>
      {custom ? (
        <div className='grid gap-4 pt-1'>
          {(
            [
              ['start', start],
              ['end', end]
            ] as const
          ).map(([name, point]) => (
            <fieldset
              key={name}
              className='grid grid-cols-2 gap-3'
            >
              <legend className='mb-2 text-sm font-medium'>
                {name === 'start' ? t('swipeNormalized.startPoint') : t('swipeNormalized.endPoint')}
              </legend>
              {(['x', 'y'] as const).map(axis => (
                <NumberField
                  key={axis}
                  label={t(`swipeNormalized.${name}${axis === 'x' ? 'X' : 'Y'}`)}
                  suffix='%'
                  min={0}
                  max={100}
                  value={Number((point[axis] * 100).toPrecision(12))}
                  onChange={value => patchInput({ [name]: { ...point, [axis]: value / 100 } })}
                />
              ))}
            </fieldset>
          ))}
        </div>
      ) : null}
    </div>
  )
}

export const swipeNormalizedAction: AutomationActionDefinition = {
  uses: 'android.swipeNormalized',
  category: 'Touch',
  iconKey: 'swipe',
  defaultInput: () => ({ start: directions[0].start, end: directions[0].end, durationMs: 300 }),
  normalizeInput: input => ({ ...readPoints(input), durationMs: numberInputValue(input, 'durationMs', 300) }),
  summary: (input, t) => {
    const { start, end } = readPoints(input)
    const direction = matchingDirection(start, end)
    const duration = numberInputValue(input, 'durationMs', 300)
    return t('swipeNormalized.summary', { direction: direction?.id ?? 'custom', duration })
  },
  renderEditor: ({ input, patchInput, patchUiState, uiState }) => (
    <SwipeNormalizedEditor
      input={input}
      patchInput={patchInput}
      patchUiState={patchUiState}
      uiState={uiState}
    />
  )
}
