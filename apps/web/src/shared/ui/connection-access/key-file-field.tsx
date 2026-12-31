'use client'

import { useState, type ChangeEvent, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { FileUploadField } from '@/components/ui/file-upload-field'
import { FormField } from '@/components/ui/form-field'
import { readCertificateFile, readPrivateKeyFile, type KeyFileProblem } from './key-files'

const readers = { key: readPrivateKeyFile, certificate: readCertificateFile } as const

/** Chooses the file of a private key or of its certificate. The caller gets the text, or an empty one without a usable file. */
export const KeyFileField = ({
  kind,
  hint,
  keptLabel,
  error,
  required,
  disabled,
  onChange
}: {
  kind: keyof typeof readers
  hint?: ReactNode
  /** Says that a file from before is still in use, until another one is chosen. */
  keptLabel?: string
  /** What is wrong with what the caller has. It hides behind a problem of the chosen file. */
  error?: string
  required?: boolean
  disabled?: boolean
  onChange: (text: string) => void
}) => {
  const t = useTranslations('signIns.fields')
  const [name, setName] = useState<string | null>(null)
  const [problem, setProblem] = useState<KeyFileProblem | null>(null)

  const choose = async ({ currentTarget }: ChangeEvent<HTMLInputElement>) => {
    const file = currentTarget.files?.[0]
    onChange('')
    setName(file?.name ?? '')
    setProblem(null)
    if (!file) return
    const read = await readers[kind](file)
    // Another file was chosen meanwhile.
    if (currentTarget.files?.[0] !== file) return
    if ('text' in read) onChange(read.text)
    else setProblem(read.problem)
  }

  return (
    <FormField
      layout='vertical'
      label={t(kind)}
      hint={hint}
      error={problem ? t(problem) : error}
      required={required}
    >
      <FileUploadField
        aria-label={t(kind)}
        filenameLabel={(name ?? keptLabel) || t('keyNone')}
        disabled={disabled}
        onChange={event => void choose(event)}
      />
    </FormField>
  )
}
