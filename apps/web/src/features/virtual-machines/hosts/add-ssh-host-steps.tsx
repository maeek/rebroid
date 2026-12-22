'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { DialogFooter, DialogHeader } from '@/components/ui/dialog'
import { Notice } from '@/components/ui/notice'
import { ResponsiveDialogDescription, ResponsiveDialogTitle } from '@/components/ui/responsive-dialog'
import { AddHostStepper } from './add-host-stepper'
import { HostAccessKey } from './host-access-key'
import { HostConnectStatus } from './host-connect-status'
import { SshStateNotice, type RekeyedKey } from './host-ssh-sections'
import type { VirtualMachineHost, VirtualMachineHostPublicKey } from '@/shared/contracts/virtual-machines'

export type SshStep = 'authorize' | 'connect'

/** What follows adding an SSH host: its key to authorize there, then its first connection until it succeeds. */
export const AddSshHostSteps = ({
  host,
  publicKey,
  initialStep = 'authorize',
  onClose,
  onDone
}: {
  host: VirtualMachineHost
  /** The key the host was added with. */
  publicKey: VirtualMachineHostPublicKey
  initialStep?: SshStep
  onClose: () => void
  onDone: () => void
}) => {
  const t = useTranslations('virtualMachines.hosts.addDialog')
  const [chosen, setStep] = useState(initialStep)
  /** A key generated here replaces the one the host came with and is not read back. */
  const [rekeyed, setRekeyed] = useState<RekeyedKey | null>(null)
  const connected = host.state.state === 'connected'
  const step = connected ? 'connect' : chosen
  const later = (
    <Button
      type='button'
      variant='secondary'
      onClick={onClose}
    >
      {t('finishLater')}
    </Button>
  )
  if (step === 'authorize')
    return (
      <>
        <AddHostStepper
          kind='ssh'
          current='authorize'
        />
        <DialogHeader>
          <ResponsiveDialogTitle className='min-w-0 pe-8 [overflow-wrap:anywhere]'>
            {t('authorizeTitle', { name: host.name })}
          </ResponsiveDialogTitle>
          <ResponsiveDialogDescription>{t('authorizeDescription')}</ResponsiveDialogDescription>
        </DialogHeader>
        <HostAccessKey
          hostId={host.id}
          username={host.ssh?.username ?? ''}
          seed={publicKey}
          fixed={rekeyed ?? undefined}
        />
        <DialogFooter>
          {later}
          <Button
            type='button'
            onClick={() => setStep('connect')}
          >
            {t('keyAdded')}
          </Button>
        </DialogFooter>
      </>
    )
  return (
    <>
      <AddHostStepper
        kind='ssh'
        current='connect'
      />
      <DialogHeader>
        <ResponsiveDialogTitle className='min-w-0 pe-8 [overflow-wrap:anywhere]'>
          {t('connectTitle', { name: host.name })}
        </ResponsiveDialogTitle>
        <ResponsiveDialogDescription>{t('connectDescription')}</ResponsiveDialogDescription>
      </DialogHeader>
      {connected ? (
        <Notice
          tone='success'
          title={t('connected')}
          description={t('connectedDescription', { name: host.name })}
        />
      ) : (
        <div className='grid min-w-0 gap-4'>
          <SshStateNotice
            host={host}
            onRekeyed={setRekeyed}
          />
          <HostConnectStatus host={host} />
        </div>
      )}
      <DialogFooter>
        {connected ? (
          <Button
            type='button'
            onClick={onDone}
          >
            {t('done')}
          </Button>
        ) : (
          <>
            <Button
              type='button'
              variant='secondary'
              onClick={() => setStep('authorize')}
            >
              {t('back')}
            </Button>
            {later}
          </>
        )}
      </DialogFooter>
    </>
  )
}
