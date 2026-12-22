'use client'

import { useState, type ChangeEvent } from 'react'
import { cutText } from '@rebroid/core/text/cut-text'
import { IconTrash } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { FileUploadField } from '@/components/ui/file-upload-field'
import { FormField } from '@/components/ui/form-field'
import { getHslColorFromCharCode, getHslColorFromCharCodeForeground } from '@/lib/hsl-from-text'
import { optimizeIconFile } from '@/shared/model/media/icon-metadata'
import { SettingsBlock } from '@/shared/ui/settings/settings-layout'
import type { FieldPath } from '@/components/ui/field-changes'

/** Settings panel row: the avatar, then the label and help, then the picker. Stacks the picker in narrow panels. */
export const UserAvatarInput = ({
  field,
  name,
  avatar,
  description,
  disabled = false,
  onChange,
  onPendingChange
}: {
  field?: FieldPath
  name: string
  avatar: string | null
  /** Replaces the file requirements, such as when an administrator manages photos. */
  description?: string
  disabled?: boolean
  onChange: (avatar: string | null) => void
  onPendingChange?: (pending: boolean) => void
}) => {
  const t = useTranslations('settingsGeneral')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string>()
  const [selection, setSelection] = useState<{ filename: string; avatar: string }>()
  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setError(undefined)
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
      setError(t('avatar.unsupportedFile'))
      return
    }
    setPending(true)
    onPendingChange?.(true)
    try {
      const prepared = await optimizeIconFile(file)
      onChange(prepared)
      setSelection({ filename: file.name, avatar: prepared })
    } catch {
      setError(t('avatar.prepareFailed'))
    } finally {
      setPending(false)
      onPendingChange?.(false)
    }
  }

  return (
    <SettingsBlock className='flex items-center gap-4 @max-[34rem]/settings-panel:items-start'>
      <Avatar className='size-11 shrink-0 touch:size-12'>
        <AvatarImage
          src={avatar ?? ''}
          alt={name ? t('avatar.alt', { name }) : t('avatar.altUnnamed')}
        />
        <AvatarFallback
          className='text-sm'
          style={{ backgroundColor: getHslColorFromCharCode(name), color: getHslColorFromCharCodeForeground(name) }}
        >
          {cutText(name, 2).toUpperCase() || '?'}
        </AvatarFallback>
      </Avatar>
      <FormField
        field={field}
        label={t('avatar.label')}
        layout='horizontal'
        description={description ?? t('avatar.description')}
        error={error}
        className='@max-[48rem]/settings-panel:flex-col @max-[48rem]/settings-panel:items-stretch @max-[48rem]/settings-panel:gap-3'
        contentClassName='@max-[48rem]/settings-panel:justify-start'
      >
        <AvatarUploadControl
          avatar={avatar}
          disabled={disabled}
          pending={pending}
          filename={selection?.avatar === avatar ? selection.filename : undefined}
          onFileChange={event => void handleFileChange(event)}
          onRemove={() => {
            onChange(null)
            setSelection(undefined)
            setError(undefined)
          }}
        />
      </FormField>
    </SettingsBlock>
  )
}

const AvatarUploadControl = ({
  avatar,
  disabled,
  pending,
  filename,
  onFileChange,
  onRemove,
  id,
  'aria-describedby': describedBy,
  'aria-invalid': invalid
}: {
  avatar: string | null
  disabled: boolean
  pending: boolean
  filename?: string
  onFileChange: (event: ChangeEvent<HTMLInputElement>) => void
  onRemove: () => void
  id?: string
  'aria-describedby'?: string
  'aria-invalid'?: boolean
}) => {
  const t = useTranslations('settingsGeneral')
  const emptyLabel = avatar ? t('avatar.current') : t('avatar.initials')
  return (
    <div className='flex min-w-0 flex-wrap items-center gap-2'>
      {avatar ? (
        <Button
          type='button'
          variant='ghost'
          disabled={disabled || pending}
          onClick={onRemove}
        >
          <IconTrash aria-hidden />
          {t('avatar.remove')}
        </Button>
      ) : null}
      <FileUploadField
        id={id}
        aria-describedby={describedBy}
        aria-invalid={invalid}
        accept='image/png,image/jpeg,image/webp'
        buttonLabel={t('avatar.choose')}
        pendingLabel={t('avatar.preparing')}
        pending={pending}
        disabled={disabled}
        filenameLabel={pending ? undefined : (filename ?? emptyLabel)}
        emptyLabel={emptyLabel}
        className='w-auto max-w-80 flex-row-reverse'
        onChange={onFileChange}
      />
    </div>
  )
}
