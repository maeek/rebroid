'use client'

import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { toast } from '@/hooks/use-toast'
import { importDraftParam } from '@/shared/model/machines/import-draft'
import { startsLikeXml, type MachineFileImporter } from '@/shared/model/machines/machine-file-importer'
import { pagePath, withQuery } from '@/shared/navigation/path'
import { describeDefinitionError } from './device-definition'
import { deviceDefinitionAccept } from './device-definition-limits'
import { deviceImportDrafts, readDeviceDefinitionFile } from './import-draft'

/** Opens the create device page filled from a definition file, which is checked here first. */
export const useDeviceDefinitionImporter = (allowed: boolean): MachineFileImporter => {
  const t = useTranslations('applications.definition')
  const router = useRouter()
  return {
    id: 'android',
    allowed,
    accept: deviceDefinitionAccept,
    // Whatever is no domain XML is read as a device definition, which then says what is wrong with it.
    matches: start => !startsLikeXml(start),
    open: async file => {
      const result = await readDeviceDefinitionFile(file)
      if (!result.ok) {
        toast({
          title: t('importFailed', { file: file.name }),
          description: describeDefinitionError(t, result.error),
          variant: 'danger'
        })
        return
      }
      const key = deviceImportDrafts.store({ fileName: result.fileName, text: result.text })
      router.push(
        withQuery(pagePath('/machines/new/android'), new URLSearchParams({ kind: 'managed', [importDraftParam]: key }))
      )
    }
  }
}
