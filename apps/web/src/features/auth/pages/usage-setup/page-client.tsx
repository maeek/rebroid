'use client'

import { useState } from 'react'
import { setupOptions } from '@rebroid/core/capabilities/index'
import { IconRefresh } from '@tabler/icons-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { MutationButton } from '@/components/ui/mutation-button'
import { Skeleton } from '@/components/ui/skeleton'
import { chosenSurfaceClassName, controlHoverClassName, controlSurfaceClassName } from '@/components/ui/surface'
import { AuthHeading } from '@/features/auth/components/auth-panel'
import { SetupStepActions, SetupStepper } from '@/features/auth/components/setup-steps'
import { useSetupDraft } from '@/features/auth/first-setup/setup-draft'
import { useFailureText } from '@/hooks/use-failure-text'
import { cn } from '@/lib/utils'
import { refreshUsageSetupSupportAction } from '@/server/orchestrator/settings/actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { featurePresentations, setupPresentations } from '@/shared/capabilities'
import { neededComposeParts } from '@/shared/capabilities/deployment'
import { backupSetupPath, settingsSetupPath } from '@/shared/model/auth-return-path'
import { DeploymentSetupLinks } from '@/shared/ui/deployment-setup/deployment-setup'
import { KindArtwork, type KindArtworkId } from '@/shared/ui/kind-artwork'
import { initialUsageSelection, reconcileUsageSelection, toggleUsageOption } from './usage-selection'
import type { FeatureFlagKey, UsageSetup, UsageSetupOption, UsageSetupOptionId } from '@/shared/contracts/feature-flags'
import type { ComposePartId } from '@/shared/model/deployment/compose-parts'

type UsageSetupPageProps = { loading: true } | { loading?: false; setup: UsageSetup; displayName: string }

const optionArtwork = {
  docker: 'docker',
  android: 'android',
  'virtual-machines': 'virtual-machine',
  'container-workspaces': 'container-workspace',
  'remote-desktops': 'remote-desktop'
} as const satisfies Record<UsageSetupOptionId, KindArtworkId>

/**
 * Phones have room for the text only. From two tiles in a row the picture stands on top. What the others need comes
 * last, in a tile as wide as the page with the picture beside the text.
 */
const tilesClassName = 'grid gap-3 @2xl/setup:grid-cols-2 @2xl/setup:gap-5 @6xl/setup:grid-cols-4'
const wideTileClassName = '@2xl/setup:col-span-full'
const tileClassName = cn(controlSurfaceClassName, 'flex min-w-0 flex-col gap-3 rounded-panel p-4 @lg/setup:p-6')
const tileBodyClassName = 'grid flex-1 content-start gap-6'
const wideTileBodyClassName = '@2xl/setup:grid-cols-[11rem_minmax(0,1fr)] @2xl/setup:items-center'
const tileArtworkClassName = 'hidden min-w-0 @2xl/setup:block'
const wideTileLinksClassName = '@2xl/setup:ps-[12.5rem]'

type TileOption = { id: UsageSetupOptionId; requires: readonly UsageSetupOptionId[] }

const requiredByOthers = (options: readonly TileOption[], id: UsageSetupOptionId) =>
  options.some(({ requires }) => requires.includes(id))

/** What others need, such as Docker, goes to the end. */
const inTileOrder = <Option extends TileOption>(options: readonly Option[]) =>
  options.toSorted((a, b) => Number(requiredByOthers(options, a.id)) - Number(requiredByOthers(options, b.id)))

const UsageTile = ({
  option,
  wide,
  composeParts,
  checked,
  clearedBy,
  disabled,
  onToggle
}: {
  option: UsageSetupOption
  wide: boolean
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
        wide && wideTileClassName,
        chosenSurfaceClassName,
        'motion-safe:transition-colors',
        !disabled && !unavailable && controlHoverClassName
      )}
    >
      <label
        htmlFor={checkboxId}
        className={cn(
          tileBodyClassName,
          wide && wideTileBodyClassName,
          'cursor-pointer has-[[data-disabled]]:cursor-not-allowed'
        )}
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
              className={cn('size-6 shrink-0 text-foreground-muted @2xl/setup:hidden', checked && 'text-primary')}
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
              <span className={cn((option.support.status !== 'available' || option.support.warning) && 'text-warning')}>
                {unavailable ? t('unavailable', { message: option.support.message }) : option.support.message}
              </span>
            ) : null}
          </span>
        </span>
      </label>
      <div className={cn(wide && wideTileLinksClassName)}>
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
    {inTileOrder(setupOptions).map(({ id }) => {
      const wide = requiredByOthers(setupOptions, id)
      return (
        <div
          key={id}
          aria-hidden='true'
          className={cn(tileClassName, wide && wideTileClassName)}
        >
          <div className={cn(tileBodyClassName, wide && wideTileBodyClassName)}>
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
      )
    })}
  </div>
)

/** The third step of the first setup: what the install is for. The choice is kept for the last step, which saves it. */
export const UsageSetupPageClient = (props: UsageSetupPageProps) => {
  const t = useTranslations('auth.usageSetup')
  const tSteps = useTranslations('auth.setupSteps')
  const failureText = useFailureText()
  const router = useRouter()
  const [setup, setSetup] = useState(props.loading ? null : props.setup)
  const { draft, update } = useSetupDraft()
  const options = setup?.options ?? []
  const selection = draft.selection ? reconcileUsageSelection(options, draft.selection) : initialUsageSelection(options)
  const [checking, setChecking] = useState(false)

  // An option stands for its features here: Docker's tile says whether this deployment has Docker.
  const isSupported = (key: FeatureFlagKey) =>
    setup?.options.find(option => option.flags.includes(key))?.selectable ?? true

  const checkAgain = async () => {
    if (!setup || checking) return
    setChecking(true)
    try {
      setSetup(unwrapActionResult(await refreshUsageSetupSupportAction()))
      update({ selection })
    } catch (checkError) {
      failureText.toast(t('errorTitle'), checkError)
    } finally {
      setChecking(false)
    }
  }

  const goOn = () => {
    update({ selection })
    router.push(settingsSetupPath)
  }

  return (
    <div className='@container/setup grid min-w-0 gap-6 sm:gap-8'>
      <SetupStepper current='features' />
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
          {inTileOrder(setup.options).map(option => (
            <UsageTile
              key={option.id}
              option={option}
              wide={requiredByOthers(setup.options, option.id)}
              composeParts={neededComposeParts(option.flags, isSupported)}
              checked={selection.selected.includes(option.id)}
              clearedBy={selection.clearedBy[option.id]}
              disabled={checking}
              onToggle={() => update({ selection: toggleUsageOption(setup.options, selection, option.id) })}
            />
          ))}
        </div>
      ) : (
        <LoadingTiles />
      )}
      <SetupStepActions disabled={checking}>
        <Button
          type='button'
          size='lg'
          variant={setup ? 'primary' : 'secondary'}
          className='@lg/setup:min-w-40'
          disabled={!setup || selection.selected.length === 0 || checking}
          onClick={goOn}
        >
          {t('continue')}
        </Button>
        <Button
          asChild
          size='lg'
          variant='outline'
        >
          <Link href={backupSetupPath}>{tSteps('back')}</Link>
        </Button>
        <MutationButton
          type='button'
          size='lg'
          variant='outline'
          disabled={!setup || checking}
          pending={checking}
          pendingLabel={t('checkAgainPending')}
          onClick={() => void checkAgain()}
        >
          <IconRefresh className='size-4' />
          {t('checkAgain')}
        </MutationButton>
      </SetupStepActions>
    </div>
  )
}
