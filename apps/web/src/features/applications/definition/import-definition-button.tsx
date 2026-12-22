'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { toast } from '@/hooks/use-toast'
import { pagePath, withQuery } from '@/shared/navigation/path'
import { DefinitionFileButton } from './definition-file-button'
import { describeDefinitionError } from './device-definition'
import { readDeviceDefinitionFile, storeImportDraft } from './import-draft'

/**
 * Opens the create device page filled from a definition file. The file is checked here, then handed over
 * through session storage under a one-time key so its contents stay out of the URL.
 */
export const ImportDefinitionButton = () => {
  const t = useTranslations('applications.definition')
  const router = useRouter()
  const [pending, setPending] = useState(false)

  const importFile = async (file: File) => {
    setPending(true)
    try {
      const result = await readDeviceDefinitionFile(file)
      if (!result.ok) {
        toast({
          title: t('importFailed', { file: file.name }),
          description: describeDefinitionError(t, result.error),
          variant: 'danger'
        })
        return
      }
      const key = storeImportDraft({ fileName: result.fileName, text: result.text })
      router.push(withQuery(pagePath('/machines/new/android'), new URLSearchParams({ kind: 'managed', import: key })))
    } catch {
      toast({ title: t('importFailed', { file: file.name }), description: t('error.unreadable'), variant: 'danger' })
    } finally {
      setPending(false)
    }
  }

  return (
    <DefinitionFileButton
      pending={pending}
      onFile={file => void importFile(file)}
    />
  )
}
