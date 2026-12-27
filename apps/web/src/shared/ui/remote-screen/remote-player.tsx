'use client'

import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { ConsolePlayer } from '@/shared/ui/console-player/console-player'
import { ConsoleTextsContext } from '@/shared/ui/console-player/console-texts'
import { sessionFilesOf } from '@/shared/ui/machine-files/session-files'
import { useRemoteScreenTexts } from './use-remote-screen-texts'
import { useRemoteSignIn } from './use-remote-sign-in'
import type { RemoteScreenPlace, RemoteScreenProps } from './types'

const allCapabilities = { control: true, clipboard: true }
const noCapabilities = { control: false, clipboard: false }
/** VNC servers take text without an agent. */
const clipboard = { state: 'agent-connected', reason: null } as const

/** A remote desktop in the console player. */
export const RemotePlayer = ({
  protocol,
  name,
  username,
  signInId,
  options,
  createSession,
  sessionsUrl,
  readIdentity,
  onTrust,
  onWithdrawn,
  chooseSignIn,
  onFiles,
  sharedFolder,
  connectAtOnce,
  connectRequest,
  machineRunning = true,
  icon = 'desktop',
  fallbackAction,
  prompt: callersPrompt = null,
  viewerHref,
  variant,
  onClosure,
  children,
  ...player
}: RemoteScreenProps & RemoteScreenPlace) => {
  const t = useTranslations('remoteScreen')
  const texts = useRemoteScreenTexts(name)
  const signIn = useRemoteSignIn({
    protocol,
    name,
    username,
    signInId,
    options,
    createSession,
    readIdentity,
    onTrust,
    onWithdrawn,
    chooseSignIn,
    connectAtOnce,
    connectRequest,
    texts,
    // A dialog would cover whatever page the mini-player is on.
    asksAtOnce: variant !== 'mini',
    mayAsk: machineRunning && !callersPrompt
  })
  const capabilities = protocol === 'vnc' && options?.viewOnly ? noCapabilities : allCapabilities
  const own = signIn.prompt
  const prompt = callersPrompt ?? (own && fallbackAction ? { ...own, actions: [...own.actions, fallbackAction] } : own)

  return (
    <ConsoleTextsContext value={texts}>
      <ConsolePlayer
        {...player}
        variant={variant}
        fullPageHref={viewerHref}
        icon={icon}
        createSession={async signal => ({ protocol, url: await signIn.open(signal), capabilities, pointer: 'tablet' })}
        remoteDesktop={signIn.remoteDesktop && { ...signIn.remoteDesktop, sharedFolder }}
        terminal={protocol === 'ssh'}
        connectRequest={connectRequest}
        onSession={session =>
          onFiles?.(session && protocol === 'ssh' ? sessionFilesOf(sessionsUrl, session.url) : null)
        }
        signIn={signIn.signIn}
        signingIn={signIn.signingIn}
        mayReconnect={signIn.mayReconnect}
        onOpened={signIn.onOpened}
        block={machineRunning ? null : 'stopped'}
        machineRunning={machineRunning}
        clipboard={clipboard}
        capabilities={capabilities}
        prompt={prompt}
        signInAction={signIn.anotherSignIn}
        fallbackAction={fallbackAction}
        badge={
          protocol === 'vnc' && signIn.unencrypted ? <Badge className='shrink-0'>{t('unencrypted')}</Badge> : undefined
        }
        onClosure={closure => {
          signIn.onClosure(closure)
          onClosure?.(closure)
        }}
        onDisconnect={signIn.onDisconnect}
      >
        {children}
        {signIn.dialogs}
      </ConsolePlayer>
    </ConsoleTextsContext>
  )
}
