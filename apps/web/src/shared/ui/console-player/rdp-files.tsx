'use client'

import { useRef, useState } from 'react'
import { IconFile, IconLoader2, IconUpload } from '@tabler/icons-react'
import { useLocale, useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { toast } from '@/hooks/use-toast'
import { formatBytes } from '@/lib/format-bytes'
import { chooseFiles, FileInput } from '@/shared/ui/machine-files/file-input'
import { PanelSection } from './console-panel'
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

type RdpFiles = {
  /** What was last copied on the computer. */
  copied: CopiedFile[]
  /** Puts files on the clipboard of the computer. Settles once they were pasted, or not in time. */
  onOffer: (files: File[]) => Promise<void>
}

/** What is on its way over the clipboard of one session. It goes on while the panel is closed. */
export const useRdpFiles = ({ copied, onOffer }: RdpFiles) => {
  const t = useTranslations('remoteScreen.files')
  /** How many files wait to be pasted. */
  const [offered, setOffered] = useState(0)
  const [saving, setSaving] = useState<readonly CopiedFile[]>([])
  const offers = useRef(0)

  const offer = async (files: File[]) => {
    offers.current += 1
    const mine = offers.current
    const count = files.length
    setOffered(count)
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
  return { copied, offered, saving, busy: offered > 0 || saving.length > 0, offer, download }
}

/**
 * Files over the clipboard of Remote Desktop, as in Microsoft's own client: what is copied on the computer can be saved
 * here, and what is chosen here can be pasted there.
 */
export const RdpFilesPanel = ({
  files: { copied, offered, saving, offer, download },
  onOffered
}: {
  files: ReturnType<typeof useRdpFiles>
  /** Files were chosen, and the person now pastes them on the screen. */
  onOffered: () => void
}) => {
  const t = useTranslations('remoteScreen.files')
  const locale = useLocale()
  const picker = useRef<HTMLInputElement>(null)

  return (
    <PanelSection
      title={t('title')}
      description={t('description')}
    >
      <Button
        type='button'
        variant='secondary'
        className='mt-1 justify-self-start'
        onClick={() => chooseFiles(picker.current)}
      >
        <IconUpload aria-hidden />
        {t('choose')}
      </Button>
      <FileInput
        ref={picker}
        label={t('choose')}
        onChoose={chosen => {
          onOffered()
          void offer(chosen)
        }}
      />
      {offered > 0 ? (
        <p
          role='status'
          className='text-xs text-foreground-muted'
        >
          {t('paste', { count: offered })}
        </p>
      ) : null}
      <h4 className='mt-3 text-sm font-medium'>{t('copied')}</h4>
      {copied.length === 0 ? (
        <p className='text-sm text-foreground-muted'>{t('empty')}</p>
      ) : (
        <ul className='-mx-2 grid'>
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
    </PanelSection>
  )
}
