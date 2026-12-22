import { useContext, useId, useRef, type ChangeEvent, type Ref } from 'react'
import { IconApps } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { FieldValidation } from '@/components/ui/field-validation'
import { FormLoadingContext } from '@/components/ui/form-loading-boundary'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ModifiedIndicator } from '@/components/ui/modified-indicator'
import { MutationButton } from '@/components/ui/mutation-button'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { AppIcon } from '@/shared/ui/app-icon/app-icon'
import { tertiaryButtonClassName } from './button-tiers'

type IconDraft = {
  iconPreview: string | null
  autoExtractIcon: boolean
  pending: boolean
  /** Locks the icon while the name stays editable. */
  disabled?: boolean
  error?: string
  onIconChange: (event: ChangeEvent<HTMLInputElement>) => void
  onClearIcon?: () => void
  onAutoExtractIconChange?: (checked: boolean) => void
  /** A quieter second action beside Change icon. Replaces the create form's reset and APK icon choices. */
  action?: IconAction
}

type DeviceNameRowProps = {
  name: string
  onNameChange: (name: string) => void
  error?: string
  disabled: boolean
  inputRef?: Ref<HTMLInputElement>
  icon: IconDraft
  /** Marks the name or icon as an unsaved change. */
  modified?: boolean
}

type IconAction = { label: string; run: () => void }

type NameRowTranslator = ReturnType<typeof useTranslations<'applications.components.deviceForm.name'>>

const secondaryIconAction = (t: NameRowTranslator, icon: IconDraft): IconAction | null => {
  if (icon.action) return icon.action
  if (icon.onClearIcon) return { label: t('resetIcon'), run: icon.onClearIcon }
  const change = icon.onAutoExtractIconChange
  if (!change) return null
  return icon.autoExtractIcon
    ? { label: t('useDefaultIcon'), run: () => change(false) }
    : { label: t('useApkIcon'), run: () => change(true) }
}

/** The device's name with its icon beside it, the way the device list shows both. */
export const DeviceNameRow = ({
  name,
  onNameChange,
  error,
  disabled,
  inputRef,
  icon,
  modified
}: DeviceNameRowProps) => {
  const t = useTranslations('applications.components.deviceForm.name')
  const loading = useContext(FormLoadingContext)
  const id = useId()
  const iconInput = useRef<HTMLInputElement>(null)
  const descriptionId = `${id}-description`
  const errorId = error ? `${id}-error` : undefined
  const trimmedName = name.trim()
  const iconAction = secondaryIconAction(t, icon)

  return (
    <div
      className={cn(
        'flex min-w-0 items-center justify-between gap-4 px-6 py-4 max-sm:px-4 touch:py-5',
        '@max-[48rem]/settings-panel:flex-col @max-[48rem]/settings-panel:items-stretch @max-[48rem]/settings-panel:gap-3'
      )}
    >
      <div className='flex min-w-0 flex-1 items-center gap-3'>
        <span aria-hidden='true'>
          {trimmedName || icon.iconPreview ? (
            <AppIcon
              appName={trimmedName || t('iconFallback')}
              icon={icon.iconPreview}
              className='size-10 shrink-0 text-sm'
            />
          ) : (
            <span className='grid size-10 shrink-0 place-items-center rounded-control bg-primary/12 text-primary'>
              <IconApps className='size-5' />
            </span>
          )}
        </span>
        <div className='grid min-w-0 gap-1'>
          <Label
            htmlFor={id}
            className='relative leading-5 touch:text-base/6'
          >
            {modified !== undefined ? <ModifiedIndicator modified={modified} /> : null}
            {t('label')}
            <span className='ml-1 text-xs font-medium text-foreground-muted'>{'*'}</span>
          </Label>
          <p
            id={descriptionId}
            className='text-xs leading-relaxed text-foreground-muted touch:text-sm/5'
          >
            {t('description')}
          </p>
          {errorId ? (
            <FieldValidation
              id={errorId}
              error={error}
            />
          ) : null}
          {icon.error ? <p className='text-xs leading-4 text-danger touch:text-sm/5'>{icon.error}</p> : null}
        </div>
      </div>
      <div className='flex w-full max-w-md min-w-0 flex-wrap items-center gap-1 @min-[64rem]/settings-panel:max-w-xl @max-[48rem]/settings-panel:max-w-none'>
        {loading ? (
          <Skeleton className='touch-control h-9 min-w-40 flex-1' />
        ) : (
          <Input
            ref={inputRef}
            id={id}
            className='touch-control min-w-40 flex-1 aria-invalid:border-danger'
            value={name}
            required
            aria-required='true'
            aria-describedby={[descriptionId, errorId].filter(Boolean).join(' ')}
            aria-invalid={error ? true : undefined}
            minLength={2}
            placeholder={t('placeholder')}
            disabled={disabled}
            onChange={event => onNameChange(event.target.value)}
          />
        )}
        <input
          ref={iconInput}
          type='file'
          accept='image/*'
          hidden
          tabIndex={-1}
          aria-label={t('iconInput')}
          disabled={disabled || icon.disabled || icon.pending}
          onChange={icon.onIconChange}
        />
        <MutationButton
          type='button'
          variant='outline'
          size='sm'
          className='shrink-0'
          pending={icon.pending}
          pendingLabel={t('preparingIcon')}
          disabled={disabled || icon.disabled || loading}
          onClick={() => iconInput.current?.click()}
        >
          {t('changeIcon')}
        </MutationButton>
        {iconAction ? (
          <Button
            type='button'
            variant='ghost'
            size='sm'
            className={cn('shrink-0', tertiaryButtonClassName)}
            disabled={disabled || icon.disabled || icon.pending}
            onClick={iconAction.run}
          >
            {iconAction.label}
          </Button>
        ) : null}
      </div>
    </div>
  )
}
