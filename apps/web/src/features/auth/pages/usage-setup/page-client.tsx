'use client'

import { useState, type ComponentType } from 'react'
import { IconBrandAndroid, IconBrandDocker, IconDeviceDesktop, IconLogout, IconRefresh } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { signOut } from 'next-auth/react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { Skeleton } from '@/components/ui/skeleton'
import { panelSurfaceClassName } from '@/components/ui/surface'
import { AuthPanel } from '@/features/auth/components/auth-panel'
import { useFailureText } from '@/hooks/use-failure-text'
import { cn } from '@/lib/utils'
import { applyUsageSetupAction, refreshUsageSetupSupportAction } from '@/server/orchestrator/settings/actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { pagePath } from '@/shared/navigation/path'
import { initialUsageSelection, reconcileUsageSelection, toggleUsageOption } from './usage-selection'
import type { UsageSetup, UsageSetupOption, UsageSetupOptionId } from '@/shared/contracts/feature-flags'

const optionIcons: Record<UsageSetupOptionId, ComponentType<{ className?: string; 'aria-hidden'?: boolean }>> = {
  android: IconBrandAndroid,
  docker: IconBrandDocker,
  'virtual-machines': IconDeviceDesktop
}

const optionLabelKeys = {
  android: 'options.android',
  docker: 'options.docker',
  'virtual-machines': 'options.virtualMachines'
} as const satisfies Record<UsageSetupOptionId, string>

const tileClass = cn(
  panelSurfaceClassName,
  'grid min-h-11 cursor-pointer grid-cols-[auto_2rem_minmax(0,1fr)] items-start gap-x-3 p-4',
  'hover:border-control-border-strong/50 hover:bg-surface-band motion-safe:transition-colors',
  'has-[[data-checked]]:border-primary/60 has-[[data-disabled]]:cursor-not-allowed has-[[data-disabled]]:opacity-70'
)

type UsageSetupPageProps = { loading: true } | { loading?: false; setup: UsageSetup; displayName: string }

const UsageTile = ({
  option,
  checked,
  clearedBy,
  disabled,
  onToggle
}: {
  option: UsageSetupOption
  checked: boolean
  clearedBy: UsageSetupOptionId | undefined
  disabled: boolean
  onToggle: () => void
}) => {
  const t = useTranslations('auth.usageSetup')
  const Icon = optionIcons[option.id]
  const labelKey = optionLabelKeys[option.id]
  const unavailable = !option.selectable
  const descriptionId = `usage-option-${option.id}-description`
  const checkboxId = `usage-option-${option.id}`
  return (
    <label
      htmlFor={checkboxId}
      className={tileClass}
    >
      <Checkbox
        id={checkboxId}
        className='mt-1.5'
        checked={checked}
        disabled={disabled || unavailable}
        onCheckedChange={onToggle}
        aria-describedby={descriptionId}
      />
      <Icon
        aria-hidden
        className='mt-0.5 size-6 text-foreground-muted'
      />
      <span className='grid min-w-0 gap-1'>
        <span className='font-medium'>{t(`${labelKey}.title`)}</span>
        <span
          id={descriptionId}
          className='grid gap-1 text-sm text-foreground-muted'
        >
          <span>{t(`${labelKey}.description`)}</span>
          {clearedBy && !checked ? (
            <span className='text-warning'>{t('clearedBy', { option: t(`${optionLabelKeys[clearedBy]}.title`) })}</span>
          ) : null}
          {option.support.message ? (
            <span className={cn(option.support.status !== 'available' && 'text-warning')}>
              {unavailable ? t('unavailable', { message: option.support.message }) : option.support.message}
            </span>
          ) : null}
        </span>
      </span>
    </label>
  )
}

const LoadingTiles = () => (
  <div className='grid gap-3'>
    {[0, 1, 2].map(index => (
      <div
        key={index}
        aria-hidden='true'
        className={cn(panelSurfaceClassName, 'grid gap-2 p-4')}
      >
        <Skeleton className='h-5 w-32' />
        <Skeleton className='h-4 w-full' />
      </div>
    ))}
  </div>
)

/** The usage setup: the initial administrator picks what the install is for, and the choice sets feature flags. */
export const UsageSetupPageClient = (props: UsageSetupPageProps) => {
  const t = useTranslations('auth.usageSetup')
  const failureText = useFailureText()
  const router = useRouter()
  const [setup, setSetup] = useState(props.loading ? null : props.setup)
  const [selection, setSelection] = useState(() => initialUsageSelection(setup?.options ?? []))
  const [pendingAction, setPendingAction] = useState<'continue' | 'check' | null>(null)
  const [error, setError] = useState<string | null>(null)

  const checkAgain = async () => {
    if (!setup || pendingAction) return
    setError(null)
    setPendingAction('check')
    try {
      const next = unwrapActionResult(await refreshUsageSetupSupportAction())
      setSetup(next)
      setSelection(current => reconcileUsageSelection(next.options, current))
    } catch (checkError) {
      setError(failureText.message(checkError))
    } finally {
      setPendingAction(null)
    }
  }

  const submit = async () => {
    if (!setup || pendingAction || selection.selected.length === 0) return
    setError(null)
    setPendingAction('continue')
    try {
      unwrapActionResult(await applyUsageSetupAction({ revision: setup.revision, selection: [...selection.selected] }))
      router.replace(pagePath('/machines'))
      router.refresh()
    } catch (submitError) {
      setError(failureText.message(submitError))
      setPendingAction(null)
    }
  }

  return (
    <AuthPanel
      title={t('title')}
      description={
        props.loading ? <Skeleton className='h-5 w-52 max-w-full' /> : t('prompt', { name: props.displayName })
      }
    >
      <div className='grid gap-5'>
        {setup ? (
          <div
            role='group'
            aria-label={t('options.label')}
            className='grid gap-3'
          >
            {setup.options.map(option => (
              <UsageTile
                key={option.id}
                option={option}
                checked={selection.selected.includes(option.id)}
                clearedBy={selection.clearedBy[option.id]}
                disabled={pendingAction !== null}
                onToggle={() => setSelection(current => toggleUsageOption(setup.options, current, option.id))}
              />
            ))}
          </div>
        ) : (
          <LoadingTiles />
        )}
        <p className='text-sm text-foreground-muted'>{t('later')}</p>
        {error ? (
          <Notice
            tone='danger'
            title={t('errorTitle')}
            description={error}
          />
        ) : null}
        <div className='grid gap-2'>
          <MutationButton
            type='button'
            size='lg'
            variant={setup ? 'primary' : 'secondary'}
            disabled={!setup || selection.selected.length === 0 || pendingAction !== null}
            pending={pendingAction === 'continue'}
            pendingLabel={t('continuePending')}
            onClick={() => void submit()}
          >
            {t('continue')}
          </MutationButton>
          <MutationButton
            type='button'
            variant='outline'
            disabled={!setup || pendingAction !== null}
            pending={pendingAction === 'check'}
            pendingLabel={t('checkAgainPending')}
            onClick={() => void checkAgain()}
          >
            <IconRefresh className='size-4' />
            {t('checkAgain')}
          </MutationButton>
          <Button
            type='button'
            variant='ghost'
            disabled={pendingAction !== null}
            onClick={() => void signOut({ callbackUrl: pagePath('/login'), redirect: true })}
          >
            <IconLogout className='size-4' />
            {t('signOut')}
          </Button>
        </div>
      </div>
    </AuthPanel>
  )
}
