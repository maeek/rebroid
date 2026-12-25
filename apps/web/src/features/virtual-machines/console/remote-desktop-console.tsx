'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { sendBff } from '@/lib/http/bff'
import { ConsolePlayer, type ConsolePlayerProps, type ConsolePrompt } from '@/shared/ui/console-player/console-player'
import { orchestratorRefusal } from '@/shared/ui/console-player/console-session'
import { IdentityDialog } from '@/shared/ui/remote-screen/identity-dialog'
import { SignInDialog } from '@/shared/ui/remote-screen/sign-in-dialog'
import { RdpAddressDialog } from './rdp-address-dialog'
import { WorkflowDialog } from './remote-desktop-dialogs'
import { virtualMachineRoute } from './use-console-info'
import { rdpInfoPollMs, rdpInfoQuery, rdpRoute } from './use-rdp-info'
import type { RdpCredentials } from '@/shared/ui/console-player/console-screen-props'
import type { ConsoleClosure, ConsoleSession } from '@/shared/ui/console-player/console-session'
import type { StateViewAction } from '@/shared/ui/state-view'
import type { MachineRdpCertificate, MachineRdpInfo } from '@rebroid/core/virtual-machines/console'

type Refusal = Extract<ConsoleClosure, 'sign_in_refused' | 'sign_in_not_allowed'>

const isRefusal = (closure: ConsoleClosure | null): closure is Refusal =>
  closure === 'sign_in_refused' || closure === 'sign_in_not_allowed'

/** Endings that the guest had no part in, so Reconnect goes on with the same sign-in. After every other one it asks. */
const keepsSignIn: readonly ConsoleClosure[] = ['machine_stopped', 'workflow', 'limit', 'identity_changed']

/** What the guest itself is missing before anyone can sign in to it. */
const guestQuestion = (info: MachineRdpInfo | undefined) => {
  if (info?.state === 'no-address') return 'address'
  return info?.certificate.state === 'changed' ? 'certificate' : null
}

/** The attempt ends once the question takes the screen's place, so it never answers. */
const untilAnswered = () => new Promise<never>(() => undefined)

/**
 * The guest's Remote Desktop in the shared player. A person types an account of the guest, which stays in this
 * component's memory for reconnects: it is no state, no input of a request and gone with the component.
 */
export const RemoteDesktopConsole = ({
  hostId,
  uuid,
  askAtOnce,
  canSetAddress,
  openConsole,
  variant,
  onClosure,
  children,
  ...player
}: Omit<ConsolePlayerProps, 'createSession' | 'remoteDesktop' | 'prompt' | 'fallbackAction' | 'onDisconnect'> & {
  hostId: string
  uuid: string
  /** The person just chose Remote Desktop, so the sign-in opens by itself. */
  askAtOnce: boolean
  canSetAddress: boolean
  openConsole: StateViewAction
}) => {
  const t = useTranslations('virtualMachines.console')
  const queryClient = useQueryClient()
  const credentials = useRef<RdpCredentials | null>(null)
  /** The person agreed to connect beside a workflow. It counts for that workflow only. */
  const duringAutomation = useRef(false)
  const automationActive = player.automation?.active === true
  useEffect(() => {
    if (!automationActive) duringAutomation.current = false
  }, [automationActive])
  /** What holds the connection up. `guest`: what `guestQuestion` says. */
  const [waitingFor, setWaitingFor] = useState<'sign-in' | 'workflow' | 'guest' | null>('sign-in')
  const [asking, setAsking] = useState(askAtOnce)
  const [refusal, setRefusal] = useState<Refusal | null>(null)
  // A dialog would cover whatever page the mini-player is on.
  const asksAtOnce = variant !== 'mini'

  const { data: info, refetch } = useQuery({
    ...rdpInfoQuery(hostId, uuid),
    refetchInterval: ({ state }) => (state.data?.state === 'no-address' ? rdpInfoPollMs : false)
  })

  const forgetSignIn = () => {
    credentials.current = null
    duringAutomation.current = false
  }
  useEffect(() => {
    const forget = () => {
      credentials.current = null
    }
    // The browser can keep a page that a person left, and bring it back.
    window.addEventListener('pagehide', forget)
    return () => {
      window.removeEventListener('pagehide', forget)
      forget()
    }
  }, [])

  const createSession = useCallback(
    async (signal: AbortSignal): Promise<ConsoleSession> => {
      const ask = (question: NonNullable<typeof waitingFor>) => {
        setWaitingFor(question)
        setAsking(asksAtOnce)
        return untilAnswered()
      }
      setWaitingFor(null)
      if (!credentials.current) return ask('sign-in')
      // A mint does not look at the certificate, and an address can come and go with every start.
      const current = await queryClient.fetchQuery(rdpInfoQuery(hostId, uuid))
      signal.throwIfAborted()
      if (guestQuestion(current)) return ask('guest')
      try {
        return await sendBff<ConsoleSession>(
          `${virtualMachineRoute(hostId, uuid)}/console/sessions`,
          { protocol: 'rdp', duringAutomation: duringAutomation.current },
          'POST',
          signal
        )
      } catch (error) {
        signal.throwIfAborted()
        if (orchestratorRefusal(error) === 'rdp_workflow_active') return ask('workflow')
        throw error
      }
    },
    [hostId, uuid, queryClient, asksAtOnce]
  )

  const question = waitingFor && (guestQuestion(info) ?? (waitingFor === 'guest' ? null : waitingFor))
  const askAgain = () => setAsking(true)
  /** After an answer: signs in with what was typed before, or asks for it. */
  const goOn = () => {
    setWaitingFor(credentials.current ? null : 'sign-in')
    setAsking(credentials.current === null)
  }

  const prompts: Record<NonNullable<typeof question>, Omit<ConsolePrompt, 'name'>> = {
    'sign-in': {
      title: refusal ? t(`closed.${refusal}`) : t('remote.signIn.waiting'),
      actions: [{ label: t('remote.signIn.open'), variant: 'primary', onClick: askAgain }]
    },
    workflow: {
      title: t('remote.workflow.waiting'),
      actions: [{ label: t('remote.workflow.open'), onClick: askAgain }]
    },
    certificate: {
      title: t('remote.certificate.title'),
      actions: [{ label: t('remote.certificate.open'), onClick: askAgain }]
    },
    address: {
      title: t('remote.address.missing'),
      description: t('remote.address.missingDetail'),
      actions: [
        ...(canSetAddress ? [{ label: t('remote.address.open'), onClick: askAgain }] : []),
        { label: t('actions.retry'), retry: true, onClick: () => void refetch() }
      ]
    }
  }
  const prompt: ConsolePrompt | null = question && {
    name: question,
    ...prompts[question],
    actions: [...prompts[question].actions, openConsole]
  }

  const trust = async (fingerprint: string) => {
    try {
      const certificate = await sendBff<MachineRdpCertificate>(`${rdpRoute(hostId, uuid)}/certificate`, { fingerprint })
      queryClient.setQueryData(rdpInfoQuery(hostId, uuid).queryKey, known => known && { ...known, certificate })
    } catch (error) {
      if (orchestratorRefusal(error) !== 'rdp_certificate_not_offered') throw error
      // The offer is too old. The next attempt shows what the guest offers now.
      await refetch()
    }
    goOn()
  }

  const handleClosure = (closure: ConsoleClosure | null) => {
    if (closure && !keepsSignIn.includes(closure)) forgetSignIn()
    if (isRefusal(closure)) {
      setRefusal(closure)
      setWaitingFor('sign-in')
      setAsking(asksAtOnce)
    }
    if (closure === 'workflow') duringAutomation.current = false
    if (closure === 'identity_changed') {
      setWaitingFor('guest')
      setAsking(asksAtOnce)
      void refetch()
    }
    onClosure?.(closure)
  }

  const remoteDesktop = useMemo(() => ({ credentials: () => credentials.current }), [])
  const dialog = (name: typeof question) => ({ open: asking && question === name, onOpenChange: setAsking })

  return (
    <ConsolePlayer
      {...player}
      variant={variant}
      createSession={createSession}
      remoteDesktop={remoteDesktop}
      prompt={prompt}
      fallbackAction={openConsole}
      onClosure={handleClosure}
      onDisconnect={() => {
        forgetSignIn()
        setRefusal(null)
        setWaitingFor('sign-in')
        setAsking(false)
      }}
    >
      {children}
      <SignInDialog
        {...dialog('sign-in')}
        title={t('remote.signIn.title')}
        description={t('remote.signIn.description')}
        domainHint={t('remote.signIn.domainHint')}
        refusal={refusal && t(`closed.${refusal}`)}
        onSignIn={typed => {
          credentials.current = typed
          setRefusal(null)
          goOn()
        }}
      />
      <WorkflowDialog
        {...dialog('workflow')}
        protocol='rdp'
        onConnect={() => {
          duringAutomation.current = true
          goOn()
        }}
      />
      <IdentityDialog
        {...dialog('certificate')}
        title={t('remote.certificate.title')}
        description={t('remote.certificate.description')}
        identity={info?.certificate.state === 'changed' ? info.certificate : null}
        onTrust={trust}
      />
      {canSetAddress ? (
        <RdpAddressDialog
          {...dialog('address')}
          hostId={hostId}
          uuid={uuid}
          stored={info?.storedAddress ?? null}
          onSaved={goOn}
        />
      ) : null}
    </ConsolePlayer>
  )
}
