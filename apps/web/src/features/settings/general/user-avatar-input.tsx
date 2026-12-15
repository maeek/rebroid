'use client'

import { useState, type ChangeEvent } from 'react'
import { useTranslations } from 'next-intl'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { FileUploadField } from '@/components/ui/file-upload-field'
import { FormField } from '@/components/ui/form-field'
import { getHslColorFromCharCode, getHslColorFromCharCodeForeground } from '@/lib/hsl-from-text'
import { optimizeIconFile } from '@/shared/model/media/icon-metadata'
import type { FieldPath } from '@/components/ui/field-changes'

export const UserAvatarInput = ({
  field,
  name,
  avatar,
  disabled = false,
  onChange,
  onPendingChange
}: {
  field?: FieldPath
  name: string
  avatar: string | null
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
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('avatar.prepareFailed'))
    } finally {
      setPending(false)
      onPendingChange?.(false)
    }
  }

  return (
    <FormField
      field={field}
      label={t('avatar.label')}
      layout='vertical'
      description={t('avatar.description')}
      error={error}
    >
      <AvatarUploadControl
        name={name}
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
  )
}

const AvatarUploadControl = ({
  name,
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
  name: string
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
    <div className='flex w-full min-w-0 items-center gap-4'>
      <Avatar className='size-16 shrink-0'>
        <AvatarImage
          src={avatar ?? ''}
          alt={name ? t('avatar.alt', { name }) : t('avatar.altUnnamed')}
        />
        <AvatarFallback
          className='text-base'
          style={{ backgroundColor: getHslColorFromCharCode(name), color: getHslColorFromCharCodeForeground(name) }}
        >
          {name.slice(0, 2).toUpperCase() || '?'}
        </AvatarFallback>
      </Avatar>
      <div className='grid min-w-0 gap-2'>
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
          onChange={onFileChange}
        />
        <Button
          type='button'
          className={avatar ? 'justify-self-start' : 'invisible justify-self-start'}
          aria-hidden={!avatar}
          tabIndex={avatar ? undefined : -1}
          variant='ghost'
          size='sm'
          disabled={disabled || pending || !avatar}
          onClick={onRemove}
        >
          {t('avatar.remove')}
        </Button>
      </div>
    </div>
  )
}
