'use client'

import { useContext } from 'react'
import { useTranslations } from 'next-intl'
import { NumberInput } from '@/components/ui/number-input'
import { formatDisplayNumber } from '@/lib/format'
import { safeVibrate } from '@/lib/safe-vibrate'
import { cn } from '@/lib/utils'
import { FormLoadingContext } from './form-loading-boundary'
import { Skeleton } from './skeleton'
import { Slider } from './slider'

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max)

const lastSliderStep = (min: number, max: number, step: number) => {
  const steps = Math.floor(Number(((max - min) / step).toPrecision(15)))
  return Math.min(max, Number((min + steps * step).toPrecision(15)))
}

type NumberFieldBaseProps = {
  id?: string
  name?: string
  'aria-describedby'?: string
  'aria-invalid'?: boolean
  value: string
  onValueChange: (value: string) => void
  min: number
  /** Where the slider and the buttons start, when smaller values can only be typed. */
  rangeMin?: number
  max?: number | null
  step?: number
  placeholder?: string
  suffix?: string
  inputSuffix?: string
  boundsPending?: boolean
  layout?: 'stacked' | 'side-by-side'
  allowEmpty?: boolean
  required?: boolean
  clampOnBlur?: boolean
  className?: string
  disabled?: boolean
  loading?: boolean
}

type NumberSliderFieldProps = NumberFieldBaseProps &
  (
    | {
        showSlider?: true
        rangeLabel: string
      }
    | {
        showSlider: false
        rangeLabel?: never
      }
  )

export const NumberSliderField = ({
  id,
  name,
  'aria-describedby': ariaDescribedBy,
  'aria-invalid': ariaInvalid,
  value,
  onValueChange,
  min,
  rangeMin = min,
  max,
  step = 1,
  placeholder,
  suffix,
  inputSuffix,
  boundsPending = false,
  layout = 'stacked',
  rangeLabel,
  showSlider = true,
  allowEmpty,
  required,
  clampOnBlur = true,
  className,
  disabled,
  loading: loadingProp = false
}: NumberSliderFieldProps) => {
  const t = useTranslations('ui')
  const formLoading = useContext(FormLoadingContext)
  const loading = loadingProp || formLoading
  const sideBySide = layout === 'side-by-side'
  const inputMax = typeof max === 'number' && Number.isFinite(max) && max >= min ? max : undefined
  const sliderMax = inputMax === undefined ? rangeMin : lastSliderStep(rangeMin, inputMax, step)
  const empty = value.trim() === ''
  const numericValue = empty ? NaN : Number(value)
  const sliderValue = Number.isFinite(numericValue) ? clamp(numericValue, rangeMin, sliderMax) : rangeMin
  const pending = loading || boundsPending

  const normalizeOnBlur = () => {
    if (ariaInvalid || empty) {
      return
    }

    const nextValue = Number(value)

    if (!Number.isFinite(nextValue)) {
      onValueChange(allowEmpty ? '' : String(min))
      return
    }

    onValueChange(String(inputMax === undefined ? Math.max(nextValue, min) : clamp(nextValue, min, inputMax)))
  }

  const number = loading ? (
    <Skeleton className='touch-control h-9 w-52 max-w-full touch:w-60' />
  ) : (
    <NumberInput
      id={id}
      name={name}
      disabled={disabled}
      aria-describedby={ariaDescribedBy}
      aria-invalid={ariaInvalid}
      value={value}
      min={min}
      buttonMin={rangeMin}
      max={inputMax}
      step={step}
      required={required}
      placeholder={placeholder}
      unit={inputSuffix}
      onBlur={clampOnBlur ? normalizeOnBlur : undefined}
      onChange={event => onValueChange(event.target.value)}
    />
  )

  const range =
    showSlider && (pending || sliderMax > rangeMin) ? (
      <div className='grid w-full min-w-0 gap-1'>
        {pending ? (
          <>
            <div className='touch-control flex h-9 items-center'>
              <Skeleton className='h-2 w-full' />
            </div>
            <div className='flex justify-between px-0.5'>
              <Skeleton className='h-3 w-12' />
              <Skeleton className='h-3 w-16' />
            </div>
          </>
        ) : (
          <>
            <Slider
              aria-label={rangeLabel}
              disabled={disabled}
              min={rangeMin}
              max={sliderMax}
              step={step}
              value={[sliderValue]}
              getAriaValueText={allowEmpty && empty ? () => t('slider.default') : undefined}
              onValueChange={v => {
                onValueChange(String(v[0]))
                safeVibrate(30)
              }}
              onValueCommit={v => {
                if (allowEmpty && empty && v[0] === rangeMin) onValueChange(String(rangeMin))
              }}
              className='touch-control min-w-0'
            />
            <div className='flex items-center justify-between px-0.5 text-xs font-medium leading-none text-foreground-subtle'>
              <span>
                {formatDisplayNumber(rangeMin)}
                {suffix}
              </span>
              <span>
                {formatDisplayNumber(sliderMax)}
                {suffix}
                {sideBySide ? ' max' : null}
              </span>
            </div>
          </>
        )}
      </div>
    ) : null

  return (
    <div className={cn('w-full min-w-0', sideBySide && '@container/number-field', className)}>
      <div
        className={cn(
          'grid items-start gap-2',
          sideBySide && '@min-[27rem]/number-field:grid-cols-[auto_minmax(0,1fr)] @min-[27rem]/number-field:gap-x-5'
        )}
      >
        {number}
        {range}
      </div>
    </div>
  )
}
