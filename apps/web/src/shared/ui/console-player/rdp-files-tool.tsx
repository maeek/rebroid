'use client'

import { useRef, useState } from 'react'
import { IconFile, IconFolder, IconLoader2, IconUpload } from '@tabler/icons-react'
import { useLocale, useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { toast } from '@/hooks/use-toast'
import { formatBytes } from '@/lib/format-bytes'
import { chooseFiles, FileInput } from '@/shared/ui/machine-files/file-input'
import { ConsoleToolbarPanel } from './console-toolbar-panel'
import type { CopiedFile } from './console-screen-props'

const save = (content: Blob, name: string) => {
  const url = URL.createObjectURL(content)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  // The browser reads it after the click.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/**
 * Files over the clipboard of Remote Desktop, as in Microsoft's own client: what is copied on the computer can be saved
 * here, and what is chosen here can be pasted there. Give it a `key` of the session.
 */
export const RdpFilesTool = ({
  copied,
  onOffer,
  connected,
  named,
  align
}: {
  /** What was last copied on the computer. */
  copied: CopiedFile[]
  /** Puts files on the clipboard of the computer. Settles once they were pasted, or not in time. */
  onOffer: (files: File[]) => Promise<void>
  connected: boolean
  named: boolean
  align: 'start' | 'center'
}) => {
  const t = useTranslations('remoteScreen.files')
  const locale = useLocale()
  const picker = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  /** How many files wait to be pasted. */
  const [offered, setOffered] = useState(0)
  const [saving, setSaving] = useState<readonly CopiedFile[]>([])
  const offers = useRef(0)

  const offer = async (files: File[]) => {
    offers.current += 1
    const mine = offers.current
    const count = files.length
    setOffered(count)
    setOpen(false)
    toast({ title: t('paste', { count }) })
    try {
      await onOffer(files)
      // Files chosen after these took their place.
      if (offers.current === mine) toast({ title: t('pasted', { count }), variant: 'success' })
    } catch {
      if (offers.current === mine)
        toast({ title: t('notPasted', { count }), description: t('notPastedReason'), variant: 'danger' })
    } finally {
      if (offers.current === mine) setOffered(0)
    }
  }
  const download = async (file: CopiedFile) => {
    setSaving(current => [...current, file])
    try {
      save(await file.read(), file.name)
    } catch {
      toast({
        title: t('notDownloaded', { name: file.name }),
        description: t('notDownloadedReason'),
        variant: 'danger'
      })
    } finally {
      setSaving(current => current.filter(other => other !== file))
    }
  }
  const busy = offered > 0 || saving.length > 0

  return (
    <>
      <ConsoleToolbarPanel
        open={open && connected}
        onOpenChange={setOpen}
        label={t('title')}
        icon={busy ? <IconLoader2 className='motion-safe:animate-spin' /> : <IconFolder />}
        named={named}
        align={align}
        disabled={!connected}
      >
        <div className='grid min-w-0 gap-3'>
          <div className='flex min-w-0 items-center gap-2'>
            <span className='min-w-0 flex-1 truncate text-sm font-medium'>{t('copied')}</span>
            <Button
              type='button'
              size='sm'
              variant='secondary'
              onClick={() => chooseFiles(picker.current)}
            >
              <IconUpload className='size-4' />
              {t('choose')}
            </Button>
          </div>
          {offered > 0 ? (
            <p
              role='status'
              className='text-xs text-foreground-muted'
            >
              {t('paste', { count: offered })}
            </p>
          ) : null}
          {copied.length === 0 ? (
            <p className='py-8 text-center text-sm text-balance text-foreground-muted'>{t('empty')}</p>
          ) : (
            <ul className='-mx-2 grid max-h-72 overflow-y-auto overscroll-contain'>
              {copied.map(file => (
                <li key={file.path}>
                  <Button
                    type='button'
                    variant='ghost'
                    className='h-auto min-h-10 w-full min-w-0 justify-start gap-2 px-2 py-1'
                    aria-label={t('download', { name: file.name })}
                    disabled={saving.includes(file)}
                    onClick={() => void download(file)}
                  >
                    {saving.includes(file) ? (
                      <IconLoader2 className='size-4 motion-safe:animate-spin' />
                    ) : (
                      <IconFile className='size-4 text-foreground-muted' />
                    )}
                    <span className='grid min-w-0 flex-1 text-left'>
                      <span
                        className='truncate'
                        title={file.path}
                      >
                        {file.path}
                      </span>
                      <span className='truncate text-xs font-normal text-foreground-muted'>
                        {formatBytes(file.bytes, { precision: 'compact', locale })}
                      </span>
                    </span>
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </ConsoleToolbarPanel>
      <FileInput
        ref={picker}
        label={t('choose')}
        onChoose={files => void offer(files)}
      />
    </>
  )
}
