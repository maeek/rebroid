'use client'

import { useTranslations } from 'next-intl'
import { useAction } from '@/hooks/use-action'
import { toast } from '@/hooks/use-toast'
import { PickFileButton } from '@/shared/ui/pick-file-button'
import type { MachineFileImporter } from '@/shared/model/machines/machine-file-importer'

/** How much of a file is read to tell what it is. */
const startLength = 1024

/**
 * Makes a machine from a file. What the file holds decides its kind, not its ending. Hidden while the account may
 * import no kind at all.
 */
export const ImportFileButton = ({ importers }: { importers: readonly MachineFileImporter[] }) => {
  const t = useTranslations('machines.importFile')
  const { run, pending } = useAction()
  const allowed = importers.filter(importer => importer.allowed)
  if (allowed.length === 0) return null

  const importFile = (file: File) => {
    const failed = (description: string) =>
      toast({ title: t('failed', { file: file.name }), description, variant: 'danger' })
    return run(
      async () => {
        const start = await file.slice(0, startLength).text()
        const importer = importers.find(({ matches }) => matches(start))
        if (importer?.allowed) await importer.open(file)
        else failed(t('notAllowed'))
      },
      { failed: () => void failed(t('unreadable')) }
    )
  }

  return (
    <PickFileButton
      accept={allowed.map(({ accept }) => accept).join(',')}
      inputLabel={t('file')}
      label={t('import')}
      pendingLabel={t('importing')}
      pending={pending}
      onFile={file => void importFile(file)}
    />
  )
}
