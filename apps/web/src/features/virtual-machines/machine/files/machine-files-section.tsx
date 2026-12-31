'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { MachineFilesLoading } from '@/shared/ui/machine-files/machine-files-loading'
import { machineConnectionsQuery } from '@/shared/ui/remote-desktop-form/machine-connections-query'
import { SharedFolderSection } from '@/shared/ui/shared-folder/shared-folder-section'
import { StateView } from '@/shared/ui/state-view'
import { ConnectionDialog, type ConnectionFormProps } from '../../console/connection-dialog'
import { machineSharedFolder, type MachineFilesState } from './use-machine-files'
import type { MachineConnectionAbilities } from '@/shared/permissions/machine-connections'

/** Stands for the choice of a machine without an SSH connection. No connection has it as its id. */
const noConnection = 'none'

/** The files of a machine: those in the guest over an SSH connection, or a folder that Remote Desktop shares with it. */
export const MachineFilesSection = ({
  hostId,
  uuid,
  hostKind,
  files,
  connections,
  onConnect
}: Pick<ConnectionFormProps, 'hostId' | 'uuid' | 'hostKind'> & {
  files: MachineFilesState
  connections?: MachineConnectionAbilities
  /** Opens Remote Desktop on the page's screen. Left out where none can open. */
  onConnect?: () => void
}) => {
  const t = useTranslations('virtualMachines.machine.files')
  const { choice, sharesFolder } = files
  const [adding, setAdding] = useState(false)
  const reach = useQuery({ ...machineConnectionsQuery(hostId, uuid), enabled: connections !== undefined }).data
  // A single connection needs no name to tell it from others.
  const own = files.connections.map(({ id, name }, _, { length }) => ({
    value: id,
    label: length > 1 ? name : t('home')
  }))
  const sources = [
    ...(own.length > 0 ? own : [{ value: noConnection, label: t('home') }]),
    ...(sharesFolder ? [{ value: 'shared', label: t('shared') }] : [])
  ]
  const mayAdd = connections?.manage === true && reach !== undefined

  if (files.loading) return <MachineFilesLoading />
  return (
    <div className='grid min-w-0 gap-4'>
      {sources.length > 1 ? (
        <SegmentedControl
          aria-label={t('source')}
          className='justify-self-start'
          value={choice ?? noConnection}
          options={sources}
          onValueChange={files.choose}
        />
      ) : null}
      {choice === null ? (
        <StateView
          scope='section'
          kind='empty'
          artwork='files'
          title={t('empty.title')}
          description={t(mayAdd ? 'empty.description' : 'empty.askOwner')}
          actions={mayAdd ? [{ label: t('empty.add'), variant: 'primary', onClick: () => setAdding(true) }] : undefined}
        />
      ) : null}
      {choice === 'shared' ? (
        <SharedFolderSection
          computer={machineSharedFolder(hostId, uuid)}
          onConnect={onConnect}
        />
      ) : null}
      {choice !== null && choice !== 'shared' ? (
        <div
          key={choice}
          ref={files.setPlace}
          className='min-w-0'
        />
      ) : null}
      {adding && reach ? (
        <ConnectionDialog
          hostId={hostId}
          uuid={uuid}
          hostKind={hostKind}
          reach={reach}
          mayType={connections?.typeAddress === true}
          connection={null}
          onClosed={() => setAdding(false)}
        />
      ) : null}
    </div>
  )
}
