'use client'

import { useRef, useState } from 'react'
import { machineFileLimits } from '@rebroid/core/contracts/machine-file-values'
import { IconFolder, IconLoader2 } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { ConsoleToolbarPanel } from '@/shared/ui/console-player/console-toolbar-panel'
import { chooseFiles, FileInput } from './file-input'
import { MachineFilesPanel } from './machine-files-panel'
import type { SessionFiles } from './session-files'

/** The files of a computer, in the toolbar of its terminal. Give it a `key` of the session. */
export const SessionFilesTool = ({
  files,
  connected,
  named,
  align
}: {
  /** Null while no session is open. */
  files: SessionFiles | null
  connected: boolean
  named: boolean
  align: 'start' | 'center'
}) => {
  const t = useTranslations('sharedUi.machineFiles')
  const failure = useFailureText()
  const picker = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [uploading, setUploading] = useState(0)
  const [revision, setRevision] = useState(0)
  const folder = useRef('')
  /** One file after another, so that many of them do not use up what a session may transfer at once. */
  const queue = useRef(Promise.resolve())

  const upload = async (target: SessionFiles, into: string, file: File) => {
    try {
      if (file.size > machineFileLimits.upload) {
        toast({ title: t('notUploaded', { name: file.name }), description: t('tooLarge'), variant: 'danger' })
        return
      }
      const { name } = await target.upload(into, file)
      toast({ title: t('uploaded', { name }), variant: 'success' })
      setRevision(previous => previous + 1)
    } catch (error) {
      failure.toast(t('notUploaded', { name: file.name }), error)
    } finally {
      setUploading(previous => previous - 1)
    }
  }
  const choose = (chosen: File[]) => {
    if (!files) return
    const into = folder.current
    setUploading(previous => previous + chosen.length)
    for (const file of chosen) queue.current = queue.current.then(() => upload(files, into, file))
  }

  return (
    <>
      <ConsoleToolbarPanel
        open={open && connected}
        onOpenChange={setOpen}
        label={t('title')}
        icon={uploading > 0 ? <IconLoader2 className='motion-safe:animate-spin' /> : <IconFolder />}
        named={named}
        align={align}
        disabled={!connected || !files}
      >
        {files ? (
          <MachineFilesPanel
            source={{ ...files, root: t('home') }}
            revision={revision}
            uploading={uploading}
            onUpload={into => {
              folder.current = into
              chooseFiles(picker.current)
            }}
          />
        ) : null}
      </ConsoleToolbarPanel>
      <FileInput
        ref={picker}
        label={t('upload')}
        onChoose={choose}
      />
    </>
  )
}
