'use client'

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { sendBff } from '@/lib/http/bff'
import { virtualMachineRoute } from '@/shared/model/machines/virtual-machine-links'
import { RemoteScreen, type RemoteScreenProps } from '@/shared/ui/remote-screen/remote-screen'
import { RdpAddressDialog } from './rdp-address-dialog'
import { chooseRdpSignIn, rdpInfoPollMs, rdpInfoQuery, rdpRoute } from './use-rdp-info'
import { untilAnswered, useWorkflowQuestion } from './use-workflow-question'
import type { VirtualMachineConsoleSession } from '@/shared/contracts/virtual-machines'
import type { ConsolePlayerProps } from '@/shared/ui/console-player/console-player'
import type { StateViewAction } from '@/shared/ui/state-view'
import type { MachineRdpCertificate } from '@rebroid/core/virtual-machines/console'

type RemoteDesktopConsoleProps = Omit<
  RemoteScreenProps,
  | 'protocol'
  | 'username'
  | 'signInId'
  | 'options'
  | 'createSession'
  | 'sessionsUrl'
  | 'readIdentity'
  | 'onTrust'
  | 'onWithdrawn'
  | 'chooseSignIn'
  | 'fallbackAction'
  | 'prompt'
> &
  Pick<ConsolePlayerProps, 'variant' | 'onPin' | 'onClosure'> & {
    hostId: string
    uuid: string
    canSetAddress: boolean
    /** Whether the account may use its saved sign-ins here. */
    savesSignIn: boolean
    openConsole: StateViewAction
  }

/** The Remote Desktop of a machine's guest, in the place of the machine's own console. */
export const RemoteDesktopConsole = ({
  hostId,
  uuid,
  canSetAddress,
  savesSignIn,
  openConsole,
  connectAtOnce,
  connectRequest = 0,
  variant,
  automation,
  onClosure,
  children,
  ...screen
}: RemoteDesktopConsoleProps) => {
  const t = useTranslations('virtualMachines.console')
  const queryClient = useQueryClient()
  // A dialog would cover whatever page the mini-player is on.
  const asksAtOnce = variant !== 'mini'
  const workflow = useWorkflowQuestion({ machine: { hostId, uuid }, protocol: 'rdp', automation, asksAtOnce })
  const query = rdpInfoQuery(hostId, uuid)
  const { data: info, refetch } = useQuery({
    ...query,
    refetchInterval: ({ state }) => (state.data?.state === 'no-address' ? rdpInfoPollMs : false)
  })
  const sessionsUrl = `${virtualMachineRoute(hostId, uuid)}/console/sessions`

  /** A session is open. Its address is known then, whatever a later read says. */
  const [open, setOpen] = useState(false)
  const [entering, setEntering] = useState(false)
  /** Counts the addresses that the person gave here. The connection goes on by itself then. */
  const [entered, setEntered] = useState(0)
  // What was typed for one address must never reach another. The first read only says which one it is.
  const address = info?.storedAddress
  const [target, setTarget] = useState({ address, number: 0 })
  if (address !== undefined && address !== target.address)
    setTarget({ address, number: target.address === undefined ? target.number : target.number + 1 })

  const createSession: RemoteScreenProps['createSession'] = async (signal, { askSignIn }) => {
    // An address can come and go with every start.
    const current = await queryClient.fetchQuery(query)
    signal.throwIfAborted()
    if (current.state === 'no-address') {
      setOpen(false)
      return untilAnswered()
    }
    const session = await workflow.mint(signal, duringAutomation =>
      sendBff<VirtualMachineConsoleSession>(
        sessionsUrl,
        { protocol: 'rdp', duringAutomation, askSignIn },
        'POST',
        signal
      )
    )
    signal.throwIfAborted()
    setOpen(true)
    return session
  }

  const addressPrompt = info?.state === 'no-address' &&
    !open && {
      name: 'address',
      title: t('remote.address.missing'),
      description: t('remote.address.missingDetail'),
      actions: [
        ...(canSetAddress ? [{ label: t('remote.address.open'), onClick: () => setEntering(true) }] : []),
        { label: t('actions.retry'), retry: true, onClick: () => void refetch() }
      ]
    }
  const prompt = addressPrompt || workflow.prompt

  return (
    <RemoteScreen
      {...screen}
      key={target.number}
      variant={variant}
      automation={automation}
      protocol='rdp'
      // Another address is another screen, which can show before or after this hears of it.
      connectAtOnce={connectAtOnce || entered > 0}
      connectRequest={connectRequest + entered}
      signInId={info?.signInId}
      createSession={createSession}
      sessionsUrl={sessionsUrl}
      readIdentity={async () => (await queryClient.fetchQuery(query)).certificate}
      onTrust={async fingerprint => {
        const certificate = await sendBff<MachineRdpCertificate>(`${rdpRoute(hostId, uuid)}/certificate`, {
          fingerprint
        })
        queryClient.setQueryData(query.queryKey, known => known && { ...known, certificate })
      }}
      // Someone may have entered another address.
      onWithdrawn={() => void refetch()}
      chooseSignIn={
        savesSignIn ? chosen => chooseRdpSignIn(queryClient, { hostId, uuid }, address ?? null, chosen) : undefined
      }
      fallbackAction={openConsole}
      prompt={prompt && { ...prompt, actions: [...prompt.actions, openConsole] }}
      onClosure={closure => {
        workflow.onClosure(closure)
        if (closure) setOpen(false)
        onClosure?.(closure)
      }}
    >
      {children}
      {workflow.dialog}
      {canSetAddress ? (
        <RdpAddressDialog
          open={Boolean(addressPrompt) && entering}
          onOpenChange={setEntering}
          hostId={hostId}
          uuid={uuid}
          stored={address ?? null}
          onSaved={() => setEntered(count => count + 1)}
        />
      ) : null}
    </RemoteScreen>
  )
}
