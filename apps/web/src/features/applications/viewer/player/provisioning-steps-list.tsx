'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { ImagePullProgress } from '@/features/applications/viewer/components/image-pull-progress'
import { cn } from '@/lib/utils'
import styles from './provisioning-steps.module.css'
import type { ProvisioningStep } from './provisioning-steps'
import type { AppDefinition } from '@/features/applications/domain/app-definition'

type ShownStep = { id: string; heading: string; detail: string | null }

// "Installing APK" says the same as "Installing the APK", so English articles and case do not count as a difference.
const comparable = (text: string) =>
  text
    .toLowerCase()
    .replace(/\b(the|a|an)\b/g, '')
    .replace(/\s+/g, ' ')
    .trim()
const sameText = (a: string, b: string) => comparable(a) === comparable(b)

/**
 * The step a starting device is on, one at a time: a segment per step, what is happening now as the heading, and what
 * comes next. A new step slides in from below while the finished one leaves upwards. The live display replaces this
 * once Android is ready.
 */
export const ProvisioningStepsList = ({ app, steps }: { app: AppDefinition; steps: ProvisioningStep[] }) => {
  const t = useTranslations('viewer.player')
  const currentIndex = steps.findIndex(step => step.state === 'current')
  const current = steps[currentIndex] ?? steps[steps.length - 1]
  const next = currentIndex >= 0 ? steps[currentIndex + 1] : undefined
  const stageTitle = app.statusDetail?.title
  const activeLabel = t(`steps.${current.id}.active`)
  const shown: ShownStep = {
    id: current.id,
    heading: activeLabel,
    detail: stageTitle && !sameText(stageTitle, activeLabel) ? stageTitle : null
  }
  const [leaving, setLeaving] = useState<{ from: ShownStep; to: string } | null>(null)
  // The first step a page shows stays still; only a change of step animates.
  const [changed, setChanged] = useState(false)
  const [previous, setPrevious] = useState(shown)
  if (previous.id !== shown.id) {
    setLeaving({ from: previous, to: shown.id })
    setChanged(true)
    setPrevious(shown)
  } else if (previous.detail !== shown.detail) {
    setPrevious(shown)
  }
  const showPullProgress = current.id === 'image' && Boolean(app.imagePullProgress)

  return (
    <div className='grid w-full max-w-xs gap-3'>
      <p className='text-xs text-foreground-muted tabular-nums'>
        {t('stepOf', { step: currentIndex + 1, total: steps.length })}
      </p>
      <ol
        aria-label={t('setupProgress')}
        className='grid gap-1'
        style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}
      >
        {steps.map(step => (
          <li
            key={step.id}
            data-state={step.state}
            aria-current={step.state === 'current' ? 'step' : undefined}
            className={styles.segment}
          >
            <span
              aria-hidden='true'
              className={styles.fill}
            />
            <span className='sr-only'>
              {t(`stepState.${step.state}`, { label: t(`steps.${step.id}.label`) })}
            </span>
          </li>
        ))}
      </ol>
      <div className='mt-2 grid overflow-hidden'>
        {leaving && leaving.to === shown.id ? (
          <div
            key={`leaving-${leaving.from.id}`}
            aria-hidden='true'
            className='pointer-events-none [grid-area:1/1] fill-mode-forwards animate-out fade-out slide-out-to-top-4 duration-200 ease-in motion-reduce:hidden'
            onAnimationEnd={event => {
              if (event.target === event.currentTarget) setLeaving(null)
            }}
          >
            <StepHeading step={leaving.from} />
          </div>
        ) : null}
        <div
          key={shown.id}
          className={cn(
            'grid gap-2 [grid-area:1/1]',
            changed &&
              'motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4 motion-safe:delay-150 motion-safe:fill-mode-both motion-safe:duration-400 motion-safe:ease-out'
          )}
        >
          <StepHeading step={shown} />
          {showPullProgress ? (
            <ImagePullProgress
              statusMessage={app.statusMessage}
              progress={app.imagePullProgress}
              className='text-left'
            />
          ) : null}
        </div>
      </div>
      {next ? (
        <p
          key={next.id}
          className='text-xs text-foreground-muted motion-safe:animate-in motion-safe:fade-in motion-safe:duration-500'
        >
          {t('next', { label: t(`steps.${next.id}.label`) })}
        </p>
      ) : null}
    </div>
  )
}

const StepHeading = ({ step }: { step: ShownStep }) => (
  <div className='grid gap-1'>
    <h3 className='text-lg font-medium text-foreground'>{step.heading}</h3>
    {step.detail ? <p className='text-sm text-foreground-muted'>{step.detail}</p> : null}
  </div>
)
