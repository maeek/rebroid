'use client'

import { useState } from 'react'
import { IconPlus, IconUpload } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { AddPoolDialog } from '../admin/add-pool-dialog'
import { UploadVolumeDialog } from '../admin/upload-volume-dialog'
import { volumeKey } from './recipe-draft'
import { useRefreshCreationOptions } from './use-creation-options'
import type { VirtualMachineCreationOptions } from '@/shared/contracts/virtual-machines'

const ShortcutButton = ({ icon, label, onClick }: { icon: React.ReactNode; label: string; onClick: () => void }) => (
  <Button
    type='button'
    variant='link'
    size='sm'
    className='h-auto gap-1 p-0 text-xs [&_svg]:size-3.5'
    onClick={onClick}
  >
    {icon}
    {label}
  </Button>
)

/** Adds a storage pool from a pool field; the new pool is chosen once the form has read it. */
export const NewPoolShortcut = ({
  options,
  onCreated
}: {
  options: VirtualMachineCreationOptions
  onCreated: (poolUuid: string) => void
}) => {
  const t = useTranslations('virtualMachines.provisioning.shortcuts')
  const refresh = useRefreshCreationOptions()
  const [open, setOpen] = useState(false)
  const { host } = options
  return (
    <>
      <ShortcutButton
        icon={<IconPlus aria-hidden />}
        label={t('newPool')}
        onClick={() => setOpen(true)}
      />
      <AddPoolDialog
        open={open}
        hosts={[{ hostId: host.hostId, name: host.name }]}
        defaultHostId={host.hostId}
        onOpenChange={setOpen}
        onCreated={pool => {
          void refresh(host.hostId).then(() => onCreated(pool.uuid))
        }}
      />
    </>
  )
}

/** Uploads an image file into a pool from an image field; the new image is chosen once the form has read it. */
export const UploadImageShortcut = ({
  options,
  poolUuid,
  onUploaded
}: {
  options: VirtualMachineCreationOptions
  /** The pool to upload into; the first running pool when it is not one of them. */
  poolUuid: string
  onUploaded: (volumeKey: string) => void
}) => {
  const t = useTranslations('virtualMachines.provisioning.shortcuts')
  const refresh = useRefreshCreationOptions()
  const [open, setOpen] = useState(false)
  const pool = options.pools.find(candidate => candidate.uuid === poolUuid) ?? options.pools[0]
  if (!pool) return null
  return (
    <>
      <ShortcutButton
        icon={<IconUpload aria-hidden />}
        label={t('upload', { pool: pool.name })}
        onClick={() => setOpen(true)}
      />
      <UploadVolumeDialog
        open={open}
        pool={{ hostId: options.host.hostId, uuid: pool.uuid, name: pool.name, path: pool.path ?? null }}
        onOpenChange={setOpen}
        onUploaded={name => {
          void refresh(options.host.hostId).then(() => onUploaded(volumeKey(pool.uuid, name)))
        }}
      />
    </>
  )
}
