'use client'

import { useState, type ComponentType, type CSSProperties } from 'react'
import {
  IconAlertTriangle,
  IconArrowBackUp,
  IconApps,
  IconChevronUp,
  IconCircle,
  IconCircleCheck,
  IconCircleDashed,
  IconCircleX,
  IconLoader2
} from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { MutationButton } from '@/components/ui/mutation-button'
import { ResponsiveDialog, ResponsiveDialogContent, ResponsiveDialogTitle } from '@/components/ui/responsive-dialog'
import { getHslColorFromCharCode } from '@/lib/hsl-from-text'
import { cn } from '@/lib/utils'
import { resolveAppIconUrl } from '@/shared/model/media/image-url'
import { AppIcon } from '@/shared/ui/app-icon/app-icon'
import { DeviceFrame, DeviceStage, deviceScreenProps } from '@/shared/ui/device-frame/device-frame'
import type { CreateAppReadiness, CreateAppReadinessTone } from './create-app-readiness'
import takeover from '@/shared/ui/page/mobile-chrome-takeover.module.css'

type Display = { width: number; height: number; dpi?: number } | null

type CreateAppSummaryProps = {
  formId: string
  name: string
  icon: string | null
  facts: string[]
  /** Undefined when the image decides the display, so there is nothing to preview. */
  display?: Display
  installsApk: boolean
  readiness: CreateAppReadiness
  creating: boolean
  pendingLabel: string
  disabled: boolean
  /** Narrow screens: the bar shows, in the navigation's place, only while the form is worth creating from. */
  takeover: boolean
  /** Starts over from a blank form, which also gives the mobile navigation back. */
  onDiscard?: () => void
}

const toneIcons: Record<CreateAppReadinessTone, { Icon: ComponentType<{ className?: string }>; className: string }> = {
  done: { Icon: IconCircleCheck, className: 'text-success' },
  todo: { Icon: IconCircleDashed, className: 'text-foreground-muted' },
  working: { Icon: IconLoader2, className: 'text-primary motion-safe:animate-spin' },
  warning: { Icon: IconAlertTriangle, className: 'text-warning' },
  blocked: { Icon: IconCircleX, className: 'text-danger' },
  optional: { Icon: IconCircle, className: 'text-foreground-muted/70' }
}

/**
 * What Create will produce, what still blocks it and what happens after it. A sticky card beside the form on wide
 * desktop pages; elsewhere a bar pinned to the bottom, in the mobile navigation's place on narrow screens, which opens
 * the same details in a drawer.
 */
export const CreateAppSummary = (props: CreateAppSummaryProps) => {
  const { formId, readiness, creating, pendingLabel, disabled, takeover: takesOver, onDiscard } = props
  const t = useTranslations('applications.create.summary')
  const [detailsOpen, setDetailsOpen] = useState(false)
  const createDisabled = disabled || !readiness.ready
  const attention = readiness.items.filter(item => item.tone === 'warning' || item.tone === 'blocked').length
  let barText = readiness.nextStep
  if (readiness.ready) barText = [t('notes', { count: attention }), props.facts[0]].filter(Boolean).join(' · ')
  if (creating) barText = t('creatingDevice')

  return (
    <aside
      aria-label={t('label')}
      // Below the desktop layout the bar takes the mobile navigation's place, and gives it back on a blank form.
      data-mobile-chrome-takeover={takesOver ? '' : undefined}
      className={cn(
        takeover.dock,
        !takesOver && 'max-lg:hidden',
        'sticky bottom-[calc(var(--console-bottom-inset)+1rem)] z-20 min-w-0',
        'lg:@min-[60rem]/create:top-[calc(var(--console-top-inset)+1rem)] lg:@min-[60rem]/create:bottom-auto lg:@min-[60rem]/create:self-start'
      )}
    >
      <div
        className={cn(
          takeover.surface,
          'flex min-w-0 items-center gap-2 rounded-full border border-surface-border/40 bg-surface-elevated py-1.5 pr-1.5 shadow-floating oled:border-surface-border/70 max-lg:pr-2',
          onDiscard ? 'pl-1.5 max-lg:pl-2' : 'pl-4',
          'lg:@min-[60rem]/create:grid lg:@min-[60rem]/create:gap-5 lg:@min-[60rem]/create:rounded-panel lg:@min-[60rem]/create:border-0 lg:@min-[60rem]/create:bg-surface-editor lg:@min-[60rem]/create:p-5 lg:@min-[60rem]/create:shadow-none'
        )}
      >
        <div className='hidden lg:@min-[60rem]/create:contents'>
          <CreateAppSummaryDetails {...props} />
        </div>
        <div className='flex min-w-0 flex-1 items-center gap-2 lg:@min-[60rem]/create:grid lg:@min-[60rem]/create:gap-2'>
          {onDiscard ? (
            <Button
              type='button'
              variant='ghost'
              size='icon-sm'
              aria-label={t('discard')}
              className='shrink-0 bg-surface-band max-lg:size-10 lg:@min-[60rem]/create:hidden'
              onClick={onDiscard}
            >
              <IconArrowBackUp
                aria-hidden='true'
                className='size-5'
              />
            </Button>
          ) : null}
          <p
            role='status'
            aria-live='polite'
            className='flex min-w-0 flex-1 items-center gap-2 text-sm lg:@min-[60rem]/create:order-last lg:@min-[60rem]/create:justify-center lg:@min-[60rem]/create:text-xs lg:@min-[60rem]/create:text-foreground-muted'
          >
            <span
              aria-hidden='true'
              className={cn(
                'size-2 shrink-0 rounded-full lg:@min-[60rem]/create:hidden',
                readiness.ready && attention === 0 ? 'bg-success' : 'bg-warning'
              )}
            />
            <span className='truncate lg:@min-[60rem]/create:hidden'>{barText}</span>
            <span className='hidden lg:@min-[60rem]/create:inline'>
              {creating ? t('creatingDevice') : readiness.hint}
            </span>
          </p>
          <Button
            type='button'
            variant='ghost'
            size='icon-sm'
            className='shrink-0 text-foreground-muted hover:text-foreground lg:@min-[60rem]/create:hidden'
            aria-label={t('showDetails')}
            aria-haspopup='dialog'
            onClick={() => setDetailsOpen(true)}
          >
            <IconChevronUp aria-hidden='true' />
          </Button>
          <ResponsiveDialog
            open={detailsOpen}
            onOpenChange={setDetailsOpen}
          >
            <ResponsiveDialogContent
              drawerClassName='max-h-[85dvh]'
              dialogClassName='max-h-[85dvh] sm:max-w-[30rem]'
            >
              <div className='grid min-h-0 gap-5 overflow-y-auto px-5 pb-[calc(env(safe-area-inset-bottom)+1.25rem)]'>
                <ResponsiveDialogTitle className='sr-only'>{t('newDevice')}</ResponsiveDialogTitle>
                <CreateAppSummaryDetails {...props} />
                <MutationButton
                  type='submit'
                  form={formId}
                  pending={creating}
                  pendingLabel={pendingLabel}
                  disabled={createDisabled}
                  className='w-full'
                  onClick={() => setDetailsOpen(false)}
                >
                  {t('createDevice')}
                </MutationButton>
              </div>
            </ResponsiveDialogContent>
          </ResponsiveDialog>
          <MutationButton
            type='submit'
            form={formId}
            size='sm'
            pending={creating}
            pendingLabel={pendingLabel}
            disabled={createDisabled}
            className='shrink-0 max-lg:h-10 max-lg:px-5 lg:@min-[60rem]/create:h-10 lg:@min-[60rem]/create:w-full'
          >
            <span
              aria-hidden='true'
              className='lg:@min-[60rem]/create:hidden'
            >
              {t('create')}
            </span>
            <span className='max-lg:sr-only @max-[60rem]/create:sr-only'>{t('createDevice')}</span>
          </MutationButton>
        </div>
      </div>
    </aside>
  )
}

/** The same phone frame as the Devices page, at the chosen screen shape, with the new app on its screen. */
const DevicePreview = ({ display, name, icon }: { display?: Display; name: string; icon: string | null }) => {
  const t = useTranslations('applications.create.summary')
  const ratio = display ? display.width / display.height : undefined
  const screen = deviceScreenProps(ratio)
  const appName = name || t('newDevice')
  // The shared stage is as tall as a portrait phone and stands frames on its bottom edge. Here the stage takes the
  // frame's own height across its column (no taller than that phone), so tablets and landscape screens sit at the top
  // beside the details instead of below empty space.
  const columnRem = ratio && ratio > 1 ? 10 : 7.5
  const stageHeight = ratio ? `min(14.25rem, ${columnRem / ratio}rem)` : undefined
  return (
    <div
      aria-hidden='true'
      data-slot='device-preview'
      {...screen}
      style={
        { ...screen.style, '--device-frame-width': '6.75rem', '--device-stage-height': stageHeight } as CSSProperties
      }
      className='w-30 shrink-0 data-[device-orientation=landscape]:w-40'
    >
      <DeviceStage>
        <DeviceFrame
          state='idle'
          backdrop={
            icon ? (
              <img
                src={resolveAppIconUrl(icon)}
                alt=''
                draggable={false}
              />
            ) : (
              <span style={{ display: 'block', backgroundColor: getHslColorFromCharCode(appName, '70%', '45%') }} />
            )
          }
        >
          {name || icon ? (
            <AppIcon
              appName={appName}
              icon={icon}
              className='size-[min(3rem,42cqi)] shrink-0 text-[min(1rem,14cqi)] shadow-[0_6px_14px_-6px_rgb(0_0_0/60%)]'
            />
          ) : (
            <span className='grid size-[min(3rem,42cqi)] place-items-center rounded-control bg-white/10 text-white/80'>
              <IconApps className='size-5' />
            </span>
          )}
        </DeviceFrame>
      </DeviceStage>
    </div>
  )
}

const CreateAppSummaryDetails = ({ name, icon, facts, display, installsApk, readiness }: CreateAppSummaryProps) => {
  const t = useTranslations('applications.create.summary')
  const trimmedName = name.trim()
  return (
    <>
      <div className='flex min-w-0 items-start gap-4'>
        <DevicePreview
          display={display}
          name={trimmedName}
          icon={icon}
        />
        <div className='grid min-w-0 content-start gap-1 pt-1'>
          <p className='truncate text-sm font-medium touch:text-base'>{trimmedName || t('newDevice')}</p>
          {facts.map(fact => (
            <p
              key={fact}
              className='text-xs leading-5 text-foreground-muted touch:text-sm/5'
            >
              {fact}
            </p>
          ))}
          {display ? (
            <p className='mt-2 inline-flex w-fit items-center gap-1.5 rounded-full bg-surface-band/70 px-2.5 py-1 text-xs text-foreground-muted'>
              {t('display')}
              <span className='whitespace-nowrap text-foreground tabular-nums'>
                {t('displaySize', { width: display.width, height: display.height })}
              </span>
            </p>
          ) : null}
        </div>
      </div>
      <ul
        aria-label={t('checklist')}
        className='grid gap-2.5 border-t border-surface-border/45 pt-4'
      >
        {readiness.items.map(item => {
          const { Icon, className } = toneIcons[item.tone]
          return (
            <li
              key={item.id}
              className='grid grid-cols-[1rem_minmax(0,1fr)] gap-x-2.5 text-sm leading-5'
            >
              <Icon
                aria-hidden='true'
                className={cn('mt-0.5 size-4', className)}
              />
              <span className='min-w-0 [overflow-wrap:anywhere]'>
                <span className={cn(item.tone === 'optional' && 'text-foreground-muted')}>{item.label}</span>
                {item.detail ? <span className='text-xs text-foreground-muted'>{` · ${item.detail}`}</span> : null}
              </span>
            </li>
          )
        })}
      </ul>
      <div className='grid gap-1 border-t border-surface-border/45 pt-4'>
        <p className='text-xs text-foreground-muted'>{t('whatHappensNext')}</p>
        <p className='text-sm leading-5'>{t('nextSteps', { installsApk: String(installsApk) })}</p>
      </div>
    </>
  )
}
