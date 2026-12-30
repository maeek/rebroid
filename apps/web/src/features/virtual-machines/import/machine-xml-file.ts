'use client'

import { machineXmlMaxLength } from '@rebroid/core/virtual-machines/limits'
import { useTranslations } from 'next-intl'
import { toast } from '@/hooks/use-toast'
import { createImportDrafts, type ImportDraft } from '@/shared/model/machines/import-draft'

export const machineXmlAccept = '.xml,application/xml,text/xml'

/** A picked domain XML on its way from the Machines page to the import page. */
export const machineImportDrafts = createImportDrafts({
  prefix: 'rebroid.machine-import.',
  maxLength: machineXmlMaxLength
})

/**
 * Reads a picked domain XML, or says in a toast why it cannot. Only its size is judged here: what it holds is the
 * host's to say, in the import plan.
 */
export const useReadMachineXmlFile = () => {
  const t = useTranslations('virtualMachines.import.pick')
  return async (file: File): Promise<ImportDraft | null> => {
    const failed = (description: string) => {
      toast({ title: t('failed', { file: file.name }), description, variant: 'danger' })
      return null
    }
    if (file.size > machineXmlMaxLength) return failed(t('tooLarge', { max: machineXmlMaxLength }))
    try {
      const text = await file.text()
      return text.trim() ? { fileName: file.name, text } : failed(t('empty'))
    } catch {
      return failed(t('unreadable'))
    }
  }
}
