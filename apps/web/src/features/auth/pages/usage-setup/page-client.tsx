'use client'

import { useState } from 'react'
import { usageSetupOptionIds } from '@rebroid/core/capabilities/index'
import { IconLogout, IconRefresh } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { signOut } from 'next-auth/react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { Skeleton } from '@/components/ui/skeleton'
import { chosenSurfaceClassName, controlHoverClassName, controlSurfaceClassName } from '@/components/ui/surface'
import { AuthHeading } from '@/features/auth/components/auth-panel'
import { useFailureText } from '@/hooks/use-failure-text'
import { cn } from '@/lib/utils'
import { applyUsageSetupAction, refreshUsageSetupSupportAction } from '@/server/orchestrator/settings/actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { featurePresentations, setupPresentations } from '@/shared/capabilities'
import { neededComposeParts } from '@/shared/capabilities/deployment'
import { pagePath } from '@/shared/navigation/path'
import { DeploymentSetupLinks } from '@/shared/ui/deployment-setup/deployment-setup'
import { KindArtwork, type KindArtworkId } from '@/shared/ui/kind-artwork'
import { initialUsageSelection, reconcileUsageSelection, toggleUsageOption } from './usage-selection'
import type { FeatureFlagKey, UsageSetup, UsageSetupOption, UsageSetupOptionId } from '@/shared/contracts/feature-flags'
import type { ComposePartId } from '@/shared/model/deployment/compose-parts'

type UsageSetupPageProps = { loading: true } | { loading?: false; setup: UsageSetup; displayName: string }

const optionArtwork = {
  docker: 'docker',
  android: 'android',
  'virtual-machines': 'virtual-machine'
} as const satisfies Record<UsageSetupOptionId, KindArtworkId>

/**
 * Phones have room for the text only. Wider pages put the picture beside it, and once three tiles fit next to each other
 * the picture stands on top.
 */
const tilesClassName = 'grid gap-3 @3xl/setup:grid-cols-3 @3xl/setup:gap-5'
const tileClassName = cn(
  controlSurfaceClassName,
  'flex min-w-0 flex-col gap-3 rounded-panel p-4 @lg/setup:p-6 @3xl/setup:gap-5'
)
const tileBodyClassName =
  'grid flex-1 content-start gap-x-6 gap-y-6 @lg/setup:grid-cols-[11rem_minmax(0,1fr)] @lg/setup:items-center @3xl/setup:grid-cols-1'
const tileArtworkClassName = 'hidden min-w-0 @lg/setup:block @3xl/setup:-mx-3'

const UsageTile = ({
  option,
  composeParts,
  checked,
  clearedBy,
  disabled,
  onToggle
}: {
  option: UsageSetupOption
  /** What it needs from the Compose file. */
  composeParts: readonly ComposePartId[]
  checked: boolean
  clearedBy: UsageSetupOptionId | undefined
  disabled: boolean
  onToggle: () => void
}) => {
  const t = useTranslations('auth.usageSetup')
  const { Icon, messages } = setupPresentations[option.id]
  const unavailable = !option.selectable
  const descriptionId = `usage-option-${option.id}-description`
  const checkboxId = `usage-option-${option.id}`
  return (
    <div
      data-chosen={checked || undefined}
      className={cn(
        tileClassName,
        chosenSurfaceClassName,
        'motion-safe:transition-colors',
        !disabled && !unavailable && controlHoverClassName
      )}
    >
      <label
        htmlFor={checkboxId}
        className={cn(tileBodyClassName, 'cursor-pointer has-[[data-disabled]]:cursor-not-allowed')}
      >
        {/* The picture of what is picked is switched on. */}
        <span
          className={cn(
            tileArtworkClassName,
            'motion-safe:transition-[filter,opacity] motion-safe:duration-200',
            !checked && 'opacity-60 grayscale'
          )}
        >
          <KindArtwork kind={optionArtwork[option.id]} />
        </span>
        <span className='grid gap-2'>
          <span className='flex min-h-6 items-center gap-3'>
            <Icon
              aria-hidden
              className={cn('size-6 shrink-0 text-foreground-muted @lg/setup:hidden', checked && 'text-primary')}
            />
            <span
              className={cn(
                'min-w-0 flex-1 text-base font-medium @lg/setup:text-lg',
                unavailable && 'text-foreground-muted'
              )}
            >
              {t(`${messages}.title`)}
            </span>
            <Checkbox
              id={checkboxId}
              checked={checked}
              disabled={disabled || unavailable}
              onCheckedChange={onToggle}
              aria-describedby={descriptionId}
            />
          </span>
          <span
            id={descriptionId}
            className='grid gap-1 text-sm text-foreground-muted [overflow-wrap:anywhere]'
          >
            <span>{t(`${messages}.description`)}</span>
            {clearedBy && !checked ? (
              <span className='text-warning'>
                {t('clearedBy', { option: t(`${setupPresentations[clearedBy].messages}.title`) })}
              </span>
            ) : null}
            {option.support.message ? (
              <span className={cn(option.support.status !== 'available' && 'text-warning')}>
                {unavailable ? t('unavailable', { message: option.support.message }) : option.support.message}
              </span>
            ) : null}
          </span>
        </span>
      </label>
      <div className='@lg/setup:ps-[12.5rem] @3xl/setup:ps-0'>
        <DeploymentSetupLinks
          name={t(`${messages}.title`)}
          docs={featurePresentations[option.flags[0]].docs}
          parts={composeParts}
          missing={unavailable}
        />
      </div>
    </div>
  )
}

const LoadingTiles = () => (
  <div className={tilesClassName}>
    {usageSetupOptionIds.map(id => (
      <div
        key={id}
        aria-hidden='true'
        className={tileClassName}
      >
        <div className={tileBodyClassName}>
          <div className={tileArtworkClassName}>
            <Skeleton className='aspect-[7/4] w-full' />
          </div>
          <div className='grid gap-2'>
            <Skeleton className='h-6 w-32' />
            <Skeleton className='h-4 w-full' />
            <Skeleton className='h-4 w-2/3' />
          </div>
        </div>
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

  // An option stands for its features here: Docker's tile says whether this deployment has Docker.
  const isSupported = (key: FeatureFlagKey) =>
    setup?.options.find(option => option.flags.includes(key))?.selectable ?? true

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
    <div className='@container/setup grid min-w-0 gap-6 sm:gap-8'>
      <AuthHeading
        title={t('title')}
        description={
          <>
            {props.loading ? (
              <Skeleton className='h-5 w-52 max-w-full' />
            ) : (
              <p>{t('prompt', { name: props.displayName })}</p>
            )}
            <p>{t('later')}</p>
          </>
        }
      />
      {setup ? (
        <div
          role='group'
          aria-label={t('options.label')}
          className={tilesClassName}
        >
          {setup.options.map(option => (
            <UsageTile
              key={option.id}
              option={option}
              composeParts={neededComposeParts(option.flags, isSupported)}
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
      {error ? (
        <Notice
          tone='danger'
          title={t('errorTitle')}
          description={error}
        />
      ) : null}
      <div className='grid gap-2 @lg/setup:flex @lg/setup:items-center'>
        <MutationButton
          type='button'
          size='lg'
          variant={setup ? 'primary' : 'secondary'}
          className='@lg/setup:min-w-40'
          disabled={!setup || selection.selected.length === 0 || pendingAction !== null}
          pending={pendingAction === 'continue'}
          pendingLabel={t('continuePending')}
          onClick={() => void submit()}
        >
          {t('continue')}
        </MutationButton>
        <MutationButton
          type='button'
          size='lg'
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
          size='lg'
          variant='ghost'
          className='@lg/setup:ms-auto'
          disabled={pendingAction !== null}
          onClick={() => void signOut({ callbackUrl: pagePath('/login'), redirect: true })}
        >
          <IconLogout className='size-4' />
          {t('signOut')}
        </Button>
      </div>
    </div>
  )
}
