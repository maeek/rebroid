'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from '@/hooks/use-toast'
import { DefinitionFileButton } from './definition-file-button'
import { readDeviceDefinitionFile, storeImportDraft } from './import-draft'

/**
 * Opens the create device page filled from a definition file. The file is checked here, then handed over
 * through session storage under a one-time key so its contents stay out of the URL.
 */
export const ImportDefinitionButton = () => {
  const router = useRouter()
  const [pending, setPending] = useState(false)

  const importFile = async (file: File) => {
    setPending(true)
    try {
      const result = await readDeviceDefinitionFile(file)
      if (!result.ok) {
        toast({ title: `Could not import ${file.name}`, description: result.error, variant: 'danger' })
        return
      }
      const key = storeImportDraft({ fileName: result.fileName, text: result.text })
      router.push(`/devices/new?${new URLSearchParams({ kind: 'managed', import: key })}`)
    } catch {
      toast({ title: `Could not import ${file.name}`, description: 'The file could not be read.', variant: 'danger' })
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
