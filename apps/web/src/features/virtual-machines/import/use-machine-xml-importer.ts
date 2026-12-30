'use client'

import { useRouter } from 'next/navigation'
import { importDraftParam } from '@/shared/model/machines/import-draft'
import { startsLikeXml, type MachineFileImporter } from '@/shared/model/machines/machine-file-importer'
import { pagePath, withQuery } from '@/shared/navigation/path'
import { machineImportDrafts, machineXmlAccept, useReadMachineXmlFile } from './machine-xml-file'

/** Opens the import page with a domain XML. */
export const useMachineXmlImporter = (allowed: boolean): MachineFileImporter => {
  const router = useRouter()
  const readFile = useReadMachineXmlFile()
  return {
    id: 'virtual-machine',
    allowed,
    accept: machineXmlAccept,
    matches: startsLikeXml,
    open: async file => {
      const draft = await readFile(file)
      if (!draft) return
      const key = machineImportDrafts.store(draft)
      router.push(withQuery(pagePath('/machines/new/vm/import'), new URLSearchParams({ [importDraftParam]: key })))
    }
  }
}
