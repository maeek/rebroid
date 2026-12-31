'use client'

import { useState } from 'react'
import { defaultGuestToolsUrl, isGuestToolsUrl } from '@rebroid/core/virtual-machines/limits'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { useAction } from '@/hooks/use-action'
import { toast } from '@/hooks/use-toast'
import {
  approveGuestToolsAction,
  downloadGuestToolsAction
} from '@/server/orchestrator/virtual-machines/actions/storage-pool-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import type { VolumePool } from './volume-actions'

/** Approves a disc of the pool as guest tools, or takes that back, and says what that means. */
export const useGuestToolsApproval = (pool: VolumePool | null) => {
  const t = useTranslations('virtualMachines.admin.volumes.guestTools')
  const router = useRouter()
  const { run, pending } = useAction()
  const set = (name: string, approved: boolean) =>
    run(
      async () => {
        if (!pool) return
        unwrapActionResult(
          await approveGuestToolsAction({ hostId: pool.hostId, poolUuid: pool.uuid, volumeName: name, approved })
        )
        toast({
          title: t(approved ? 'approved' : 'withdrawn', { name }),
          description: t(approved ? 'approvedDescription' : 'withdrawnDescription'),
          variant: 'success'
        })
        router.refresh()
      },
      { failed: t('failed') }
    )
  return { set, pending }
}

const sha256Pattern = /^[0-9a-f]{64}$/i

const DownloadForm = ({ pool, onOpenChange }: { pool: VolumePool; onOpenChange: (open: boolean) => void }) => {
  const t = useTranslations('virtualMachines.admin.volumes.guestTools.dialog')
  const router = useRouter()
  const [url, setUrl] = useState(defaultGuestToolsUrl)
  const [sha256, setSha256] = useState('')
  const { run, pending, failure, clearFailure } = useAction()
  const link = url.trim()
  const hash = sha256.trim()
  const isLink = isGuestToolsUrl(link)
  const isHash = hash === '' || sha256Pattern.test(hash)

  const submit = () =>
    run(async () => {
      const { volume } = unwrapActionResult(
        await downloadGuestToolsAction({
          hostId: pool.hostId,
          poolUuid: pool.uuid,
          url: link,
          sha256: hash.toLowerCase() || null
        })
      )
      toast({ title: t('started', { name: volume }), description: t('startedDescription'), variant: 'success' })
      onOpenChange(false)
      router.refresh()
    })

  return (
    <DialogForm
      submitLabel={t('submit')}
      pendingLabel={t('pending')}
      submitDisabled={!isLink || !isHash}
      pending={pending}
      failure={failure}
      failed={failure !== null}
      onSubmit={() => void submit()}
    >
      <FormField
        layout='vertical'
        label={t('url')}
        description={t(link === defaultGuestToolsUrl ? 'urlDefault' : 'urlDescription')}
        required
        error={isLink ? undefined : t('urlInvalid')}
      >
        <Input
          name='url'
          type='url'
          required
          autoComplete='off'
          spellCheck={false}
          className='font-mono'
          value={url}
          onChange={event => {
            clearFailure()
            setUrl(event.target.value)
          }}
        />
      </FormField>
      <FormField
        layout='vertical'
        label={t('sha256')}
        description={t('sha256Description')}
        error={isHash ? undefined : t('sha256Invalid')}
      >
        <Input
          name='sha256'
          autoComplete='off'
          autoCapitalize='none'
          spellCheck={false}
          className='font-mono'
          value={sha256}
          onChange={event => {
            clearFailure()
            setSha256(event.target.value)
          }}
        />
      </FormField>
    </DialogForm>
  )
}

/** Downloads guest tools from a link into the pool. The bell shows how the download goes. */
export const DownloadGuestToolsDialog = ({
  pool,
  open,
  onOpenChange
}: {
  pool: VolumePool
  open: boolean
  onOpenChange: (open: boolean) => void
}) => {
  const t = useTranslations('virtualMachines.admin.volumes.guestTools.dialog')
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('title')}
      description={t('description', { pool: pool.name })}
    >
      <DownloadForm
        pool={pool}
        onOpenChange={onOpenChange}
      />
    </FormDialog>
  )
}
