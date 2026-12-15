'use client'

import { useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { FormField } from '@/components/ui/form-field'
import { Notice } from '@/components/ui/notice'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { useFailureText } from '@/hooks/use-failure-text'
import { usePickerOptions } from '@/hooks/use-picker-options'
import { getBff } from '@/lib/http/bff'
import { useFormatters } from '@/lib/use-formatters'
import type { ApkChoice } from '@/shared/contracts/apk-library'
import type { UploadedApk } from '@/shared/contracts/application'

const readSavedApks = (signal: AbortSignal) => getBff<ApkChoice[]>('/api/bff/apks', signal)

export const SavedApkPicker = ({
  disabled,
  label,
  triggerVariant = 'ghost',
  triggerSize,
  onChoose
}: {
  disabled: boolean
  label?: string
  triggerVariant?: 'ghost' | 'outline'
  triggerSize?: 'sm'
  onChoose: (apk: UploadedApk) => void | Promise<void>
}) => {
  const t = useTranslations('applications.apks.picker')
  const failureText = useFailureText()
  const formatters = useFormatters()
  const triggerLabel = label ?? t('trigger')
  const [open, setOpen] = useState(false)
  const { items: choices, loading, error: loadError, retry } = usePickerOptions(['saved-apks'], open, readSavedApks)
  const [selected, setSelected] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string>()
  const cancelButton = useRef<HTMLButtonElement>(null)
  const choosing = useRef(false)
  const canChoose = !disabled && choices?.some(choice => choice.id === selected)

  const close = () => setOpen(false)

  const choose = async () => {
    if (!canChoose || choosing.current) return
    choosing.current = true
    setPending(true)
    setError(undefined)
    try {
      const apk = await getBff<UploadedApk>(`/api/bff/apks?id=${encodeURIComponent(selected)}`)
      await onChoose(apk)
      close()
    } catch (cause) {
      setError(failureText.message(cause, t('unavailable')))
    } finally {
      choosing.current = false
      setPending(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next, event) => {
        if (pending) {
          event.cancel()
          return
        }
        if (next) {
          setOpen(true)
          setSelected('')
          setError(undefined)
        } else {
          close()
        }
      }}
    >
      <DialogTrigger asChild>
        <Button
          type='button'
          variant={triggerVariant}
          size={triggerSize}
          disabled={disabled}
        >
          {triggerLabel}
        </Button>
      </DialogTrigger>
      <DialogContent
        initialFocus={cancelButton}
        className='grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden sm:max-w-md'
      >
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>
        <div className='scrollbar-thin grid min-h-0 content-start gap-3 overflow-y-auto transform-gpu overscroll-contain p-1 -m-1'>
          {error ? <Notice tone='danger'>{error}</Notice> : null}
          {loadError ? <Notice tone='danger'>{failureText.message(loadError, t('loadFailed'))}</Notice> : null}
          {loading && !choices?.length ? (
            <p
              role='status'
              className='text-sm text-foreground-muted'
            >
              {t('loading')}
            </p>
          ) : null}
          {!loading && choices?.length === 0 && !loadError ? (
            <p className='text-sm text-foreground-muted'>{t('empty')}</p>
          ) : null}
          {choices?.length ? (
            <FormField
              label={t('field')}
              layout='vertical'
            >
              <SingleSelectCombobox
                inline
                options={choices.map(apk => {
                  const name = apk.displayName ?? apk.originalName
                  return {
                    value: apk.id,
                    label: name,
                    description: [
                      apk.originalName !== name ? apk.originalName : null,
                      apk.packageName,
                      apk.sha256.slice(0, 12),
                      formatters.bytes(apk.sizeBytes),
                      apk.isShared ? t('sharedLibrary') : null
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  }
                })}
                value={selected}
                onValueChange={setSelected}
                disabled={pending}
                placeholder={t('search')}
              />
            </FormField>
          ) : null}
        </div>
        <DialogActions
          leading={
            loadError ? (
              <Button
                type='button'
                variant='ghost'
                onClick={retry}
                disabled={loading || pending}
              >
                {t('retry')}
              </Button>
            ) : null
          }
          cancelRef={cancelButton}
          cancelVariant='ghost'
          onCancel={close}
          pending={pending}
          pendingLabel={t('selecting')}
          disabled={!canChoose}
          onSubmit={() => void choose()}
          submitLabel={t('submit')}
        />
      </DialogContent>
    </Dialog>
  )
}
