import { useId, useRef, type ReactNode } from 'react'
import { IconPackage, IconUpload } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { FieldValidation } from '@/components/ui/field-validation'
import { FileDropZone } from '@/components/ui/file-drop-zone'
import { ModifiedIndicator } from '@/components/ui/modified-indicator'
import { OperationProgress } from '@/components/ui/operation-progress'
import { SavedApkPicker } from '@/features/applications/apks/saved-apk-picker'
import { uploadTransferDetails, type UploadTransfer } from '@/lib/http/upload-transfer'
import { useFormatters } from '@/lib/use-formatters'
import { cn } from '@/lib/utils'
import { SettingsBlock } from '@/shared/ui/settings/settings-layout'
import { tertiaryButtonClassName } from './button-tiers'
import type { UploadedApk } from '@/shared/contracts/application'

type ApkFile = { name: string; detail?: string }

type DeviceApkRowProps = {
  uploadedApk: UploadedApk | null
  /** A file to show when no APK was just uploaded, such as the one a device already has. */
  currentFile?: ApkFile | null
  label?: ReactNode
  description?: string
  /** Label for the quiet action that clears the selection. */
  clearLabel?: string
  /** Marks the APK as an unsaved change. */
  modified?: boolean
  pendingApkName: string | null
  isUploadingApk: boolean
  apkUploadProgress: number | null
  /** Bytes sent and the send rate, shown beside the percentage. */
  apkUploadTransfer?: UploadTransfer | null
  onApkSelect: (file: File | null) => void
  onSavedApkSelect: (apk: UploadedApk) => void
  onClearApk?: () => void
  uploadDisabled: boolean
  disabled: boolean
  error?: string
  /** Shown under the file name, for example the Google Play services check. */
  status?: ReactNode
}

const PackageTile = () => (
  <span
    aria-hidden='true'
    className='grid size-10 shrink-0 place-items-center rounded-control bg-surface-panel text-foreground-muted'
  >
    <IconPackage className='size-5' />
  </span>
)

/** An APK drop zone with three states: empty, uploading and analyzing, and ready to install. */
export const DeviceApkRow = ({
  uploadedApk,
  currentFile,
  label,
  description,
  clearLabel,
  modified,
  pendingApkName,
  isUploadingApk,
  apkUploadProgress,
  apkUploadTransfer,
  onApkSelect,
  onSavedApkSelect,
  onClearApk,
  uploadDisabled,
  disabled,
  error,
  status
}: DeviceApkRowProps) => {
  const t = useTranslations('applications.components.deviceForm.apk')
  const formatters = useFormatters()
  const fileInput = useRef<HTMLInputElement>(null)
  const errorId = `${useId()}-apk-error`
  const file: ApkFile | null = uploadedApk
    ? {
        name: uploadedApk.originalName,
        detail: [uploadedApk.packageName, formatters.bytes(uploadedApk.sizeBytes)].filter(Boolean).join(' · ')
      }
    : (currentFile ?? null)
  const pickFile = () => fileInput.current?.click()
  const analyzing = apkUploadProgress === 100
  const uploadStatus = [
    t('uploading', { progress: apkUploadProgress ?? 0 }),
    ...uploadTransferDetails(apkUploadTransfer)
  ].join(' · ')
  let content: ReactNode

  if (isUploadingApk) {
    content = (
      <div className='flex min-w-0 items-center gap-3'>
        <PackageTile />
        <div className='grid min-w-0 flex-1 gap-2'>
          <p className='flex min-w-0 flex-wrap items-baseline gap-x-2 text-sm'>
            <span className='truncate font-medium'>{pendingApkName}</span>
            <span className='text-xs text-foreground-muted tabular-nums'>
              {analyzing ? t('analyzing') : uploadStatus}
            </span>
          </p>
          <OperationProgress
            value={apkUploadProgress}
            label={t('progress')}
            className='h-1'
          />
        </div>
      </div>
    )
  } else if (file) {
    content = (
      <div className='flex min-w-0 flex-wrap items-center gap-3'>
        <PackageTile />
        <div className='grid min-w-0 flex-[1_1_10rem] gap-1.5'>
          <p className='flex min-w-0 flex-wrap items-baseline gap-x-2 text-sm'>
            <span className='font-medium [overflow-wrap:anywhere]'>{file.name}</span>
            {file.detail ? <span className='text-xs text-foreground-muted'>{file.detail}</span> : null}
          </p>
          {status}
        </div>
        <div className='flex min-w-0 flex-wrap items-center gap-1'>
          <Button
            type='button'
            variant='outline'
            size='sm'
            disabled={disabled || uploadDisabled}
            onClick={pickFile}
          >
            {t('replace')}
          </Button>
          <SavedApkPicker
            label={t('fromLibrary')}
            triggerVariant='outline'
            triggerSize='sm'
            disabled={disabled}
            onChoose={onSavedApkSelect}
          />
          {onClearApk ? (
            <Button
              type='button'
              variant='ghost'
              size='sm'
              className={tertiaryButtonClassName}
              disabled={disabled}
              onClick={onClearApk}
            >
              {clearLabel ?? t('remove')}
            </Button>
          ) : null}
        </div>
      </div>
    )
  } else {
    content = (
      <div className='flex min-w-0 flex-wrap items-center gap-3'>
        <PackageTile />
        <div className='grid min-w-0 flex-[1_1_10rem] gap-0.5'>
          <p className='text-sm font-medium'>{t('dropTitle')}</p>
          <p className='text-xs text-foreground-muted'>{t('dropHint')}</p>
        </div>
        <div className='flex min-w-0 flex-wrap items-center gap-2'>
          <Button
            type='button'
            variant='outline'
            size='sm'
            disabled={disabled || uploadDisabled}
            onClick={pickFile}
          >
            <IconUpload
              aria-hidden='true'
              className='size-4 text-primary'
            />
            {t('upload')}
          </Button>
          <SavedApkPicker
            label={t('chooseFromLibrary')}
            triggerVariant='outline'
            triggerSize='sm'
            disabled={disabled}
            onChoose={onSavedApkSelect}
          />
        </div>
      </div>
    )
  }

  return (
    <SettingsBlock className='grid gap-3'>
      <div className='grid gap-1'>
        <p className='relative text-sm leading-5 font-medium touch:text-base/6'>
          {modified !== undefined ? <ModifiedIndicator modified={modified} /> : null}
          {label ??
            t.rich('label', {
              optional: chunks => <span className='font-normal text-foreground-muted'>{chunks}</span>
            })}
        </p>
        <p className='text-xs leading-relaxed text-foreground-muted touch:text-sm/5'>
          {description ?? t('description')}
        </p>
      </div>
      <FileDropZone
        disabled={disabled || isUploadingApk || uploadDisabled}
        onFiles={([dropped]) => onApkSelect(dropped ?? null)}
      >
        <input
          ref={fileInput}
          type='file'
          accept='.apk,application/vnd.android.package-archive'
          hidden
          tabIndex={-1}
          aria-label={t('fileInput')}
          aria-invalid={error ? true : undefined}
          disabled={disabled || uploadDisabled || isUploadingApk}
          onChange={event => {
            onApkSelect(event.target.files?.[0] ?? null)
            event.target.value = ''
          }}
        />
        <div
          aria-busy={isUploadingApk || undefined}
          className={cn(
            'rounded-panel px-4 py-3',
            file || isUploadingApk
              ? 'bg-control inset-ring inset-ring-control-border/35'
              : 'border border-dashed border-control-border/70'
          )}
        >
          {content}
        </div>
      </FileDropZone>
      {error ? (
        <FieldValidation
          id={errorId}
          error={error}
        />
      ) : null}
    </SettingsBlock>
  )
}

/** Inline result of the Google Play services check for an APK that needs them. */
export const GooglePlayIncluded = () => {
  const t = useTranslations('applications.components.deviceForm.apk.googlePlay')
  return (
    <span className='flex flex-wrap items-center gap-2 text-xs text-foreground-muted'>
      <Badge variant='success'>{t('included')}</Badge>
      {t('includedDescription')}
    </span>
  )
}
