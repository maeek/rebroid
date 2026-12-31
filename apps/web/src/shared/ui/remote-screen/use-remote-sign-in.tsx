'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { saveTypedSignIn, type TypedSignIn } from '@/shared/ui/connection-access/save-typed-sign-in'
import { savedSignInsQuery } from '@/shared/ui/connection-access/saved-sign-ins-query'
import { signInFits } from '@/shared/ui/connection-access/sign-in-draft'
import {
  closureReconnects,
  consoleClosureOf,
  orchestratorRefusal,
  type ConsoleClosure
} from '@/shared/ui/console-player/console-session'
import { IdentityDialog, type RemoteIdentity } from './identity-dialog'
import { PassphraseDialog } from './passphrase-dialog'
import { PromptsDialog } from './prompts-dialog'
import { SignInDialog } from './sign-in-dialog'
import { signInExchange, type SignInHandlers, type SignInPrompts, type SocketCredentials } from './sign-in-exchange'
import { SshSignInDialog, type KeyProblem } from './ssh-sign-in-dialog'
import { VncSignInDialog } from './vnc-sign-in-dialog'
import type { RemoteScreenProps } from './types'
import type { ConsolePrompt } from '@/shared/ui/console-player/console-player'
import type { RdpCredentials, SessionSignIn } from '@/shared/ui/console-player/console-screen-props'
import type { ConsoleTexts } from '@/shared/ui/console-player/console-texts'
import type { StateViewAction } from '@/shared/ui/state-view'

/** What a person has to answer before the screen shows. */
type Question =
  | { name: 'start' }
  /** `answer` sends it over the connection that asked. Without one, the next connection takes it. */
  | { name: 'sign-in'; answer?: (credentials: SocketCredentials) => void }
  /** The key of the saved sign-in is encrypted. `number` tells one question from the next. */
  | { name: 'passphrase'; number: number; wrong: boolean; answer: (passphrase: string) => void }
  | { name: 'prompts'; prompts: SignInPrompts; answer: (answers: string[]) => void }
  | { name: 'identity' }

/**
 * A sign-in to save once the computer accepted it, the start command it was typed for, and the saved one that it
 * replaces. `typed` is null once nobody can tell any more whether the computer accepted that.
 */
type SignInToSave = { typed: TypedSignIn | null; command: string; replaces: string | null }

type Refusal = Extract<ConsoleClosure, 'sign_in_refused' | 'sign_in_not_allowed'>

const isRefusal = (closure: ConsoleClosure | null): closure is Refusal =>
  closure === 'sign_in_refused' || closure === 'sign_in_not_allowed'

/** Endings that say nothing about the sign-in, so Reconnect goes on with the same one. After others it asks again. */
const keepsSignIn = (closure: ConsoleClosure) =>
  closureReconnects(closure) ||
  closure === 'machine_stopped' ||
  closure === 'workflow' ||
  closure === 'limit' ||
  closure === 'identity_changed' ||
  closure.startsWith('remote_')

/** Whether a form stays open when the connection that asked for it ends: the next one takes what is typed. */
const formOutlives = (closure: ConsoleClosure) =>
  closureReconnects(closure) || closure === 'idle' || closure === 'expired'

/** The attempt ends once the question takes the screen's place, so it never answers. */
const untilAnswered = () => new Promise<never>(() => undefined)

/**
 * Signs a person in to a computer that Rebroid only connects to, for a screen or for its files alone. What they type
 * stays in this hook's memory: it is no state and gone with the component. It is in a request only when the person chose
 * to save it, and then once the computer accepted it.
 */
export const useRemoteSignIn = ({
  protocol,
  name,
  username,
  signInId = null,
  options,
  createSession,
  readIdentity,
  onTrust,
  onWithdrawn,
  chooseSignIn,
  connectAtOnce = true,
  connectRequest = 0,
  texts,
  asksAtOnce,
  mayAsk
}: Pick<
  RemoteScreenProps,
  | 'protocol'
  | 'name'
  | 'username'
  | 'signInId'
  | 'options'
  | 'createSession'
  | 'readIdentity'
  | 'onTrust'
  | 'onWithdrawn'
  | 'chooseSignIn'
  | 'connectAtOnce'
  | 'connectRequest'
> & {
  texts: ConsoleTexts
  /** A question opens its dialog by itself. */
  asksAtOnce: boolean
  /** The computer runs, and the caller asks nothing first. */
  mayAsk: boolean
}) => {
  const t = useTranslations('remoteScreen')
  const failure = useFailureText()
  const queryClient = useQueryClient()

  const [question, setQuestion] = useState<Question | null>(() => {
    if (!connectAtOnce) return { name: 'start' }
    return protocol === 'rdp' && signInId === null ? { name: 'sign-in' } : null
  })
  const [asking, setAsking] = useState(connectAtOnce && asksAtOnce)
  const [refusal, setRefusal] = useState<Refusal | null>(null)
  /** It can hold a private key, from the answer that it is encrypted to the end of the sign-in. */
  const [keyProblem, setKeyProblem] = useState<KeyProblem | null>(null)
  const [signingIn, setSigningIn] = useState(false)
  const [unencrypted, setUnencrypted] = useState(false)
  /** What `readIdentity` said after another computer answered. */
  const [offer, setOffer] = useState<RemoteIdentity | null>(null)

  /** For VNC and SSH, which the orchestrator signs in to. */
  const credentials = useRef<SocketCredentials | null>(null)
  /** For Remote Desktop, which the browser signs in to itself. */
  const rdpCredentials = useRef<RdpCredentials | null>(null)
  /** The sign-in cannot be repeated without the person: it took a private key, or answers to questions. */
  const once = useRef(false)
  const keyProblems = useRef(0)
  /** The last connection that took this sign-in opened, so losing it says nothing against the sign-in. */
  const opened = useRef(false)

  /** The person typed the sign-in in use, so a saved one is left out. */
  const typed = useRef(false)
  /** The saved sign-in that did not work here. The person is asked from then on, until another one is chosen. */
  const [failedSignIn, setFailedSignIn] = useState<string | null>(null)
  /** One that was saved or chosen here is used at once, also where the caller does not hear of it any more. */
  const [choice, setChoice] = useState({ given: signInId, used: signInId })
  if (choice.given !== signInId) setChoice({ given: signInId, used: signInId })
  const usedSignIn = choice.used
  const asksPerson = usedSignIn === null || failedSignIn === usedSignIn
  /** The browser signs in to Remote Desktop itself, so a sign-in that has to be typed comes before the connection. */
  const asksFirst = protocol === 'rdp' && asksPerson

  const pageCommand = protocol === 'ssh' ? (options?.command ?? '') : ''
  /** What the last connection said that it runs. Someone may have changed it since the page read the options. */
  const [saidCommand, setSaidCommand] = useState<string | null>(null)
  const command = saidCommand ?? pageCommand
  const [commandChanged, setCommandChanged] = useState(false)
  /** The command that the person saw when they typed the sign-in in use, which is for no other one. */
  const typedFor = useRef('')
  /** A saved sign-in is for one command as well, so for another one a new sign-in is saved. */
  const replacedSignIn = command === pageCommand ? usedSignIn : null
  const { data: signIns } = useQuery({ ...savedSignInsQuery, enabled: chooseSignIn !== undefined })
  const fitting = signIns?.signIns.filter(saved => signInFits(saved, protocol)) ?? []

  /** The person's choice in the form. It stays when the computer rejects the sign-in, for the next try. */
  const [saves, setSaves] = useState(false)
  /** Kept for as long as the typed sign-in that it belongs to, and never longer than until the screen opens. */
  const toSave = useRef<SignInToSave | null>(null)

  const forgetSignIn = () => {
    typed.current = false
    toSave.current = null
    credentials.current = null
    rdpCredentials.current = null
    once.current = false
    opened.current = false
    setKeyProblem(null)
  }
  useEffect(() => {
    const forget = () => {
      toSave.current = null
      credentials.current = null
      rdpCredentials.current = null
    }
    const leave = () => {
      forget()
      setKeyProblem(null)
    }
    // The browser can keep a page that a person left, and bring it back.
    window.addEventListener('pagehide', leave)
    return () => {
      window.removeEventListener('pagehide', leave)
      forget()
    }
  }, [])

  const ask = (next: Question) => {
    setQuestion(next)
    setAsking(asksAtOnce)
  }
  const goOn = () => {
    setQuestion(null)
    setAsking(false)
  }

  const handlers: SignInHandlers = {
    onSignInNeeded: (problem, answer, nextCommand) => {
      setSigningIn(true)
      if (nextCommand !== (credentials.current ? typedFor.current : command)) {
        setCommandChanged(true)
        forgetSignIn()
      }
      setSaidCommand(nextCommand)
      if (problem) {
        const { username: typedUsername = '', privateKey = '', certificate = '' } = credentials.current ?? {}
        // The saved one is of no use until somebody changes it.
        if (!credentials.current) setFailedSignIn(usedSignIn)
        forgetSignIn()
        keyProblems.current += 1
        const number = keyProblems.current
        if (problem === 'refused') setRefusal('sign_in_refused')
        else
          setKeyProblem(
            problem === 'key'
              ? { problem, number }
              : { problem, number, username: typedUsername, privateKey, certificate }
          )
      }
      if (credentials.current) {
        // Until this one opens the screen, only the person sends it again: every try can count against the account.
        opened.current = false
        answer(credentials.current)
      } else {
        once.current = false
        ask({ name: 'sign-in', answer })
      }
    },
    onPassphraseNeeded: (wrong, answer) => {
      setSigningIn(true)
      once.current = true
      keyProblems.current += 1
      ask({ name: 'passphrase', number: keyProblems.current, wrong, answer })
    },
    onPrompts: (prompts, answer) => {
      setSigningIn(true)
      once.current = true
      // The answers can be what lets the person in, after a password or a key that was rejected.
      if (toSave.current) toSave.current.typed = null
      ask({ name: 'prompts', prompts, answer })
    },
    onReady: encrypted => {
      // It was for this connection only.
      if (once.current) credentials.current = null
      setSigningIn(false)
      setQuestion(null)
      setRefusal(null)
      setCommandChanged(false)
      setKeyProblem(null)
      setUnencrypted(!encrypted)
    },
    onEnded: reason => {
      setSigningIn(false)
      const keepsForm = reason !== null && formOutlives(consoleClosureOf(reason))
      if (!keepsForm || question?.name !== 'sign-in') setKeyProblem(null)
      setQuestion(current => {
        if (current?.name === 'sign-in' && current.answer) return keepsForm ? { name: 'sign-in' } : null
        return current?.name === 'prompts' || current?.name === 'passphrase' ? null : current
      })
    }
  }
  const latest = useRef(handlers)
  useEffect(() => {
    latest.current = handlers
  })
  const signIn = useCallback<SessionSignIn>(
    (socket, screen) =>
      signInExchange({
        onSignInNeeded: (...event) => latest.current.onSignInNeeded(...event),
        onPassphraseNeeded: (...event) => latest.current.onPassphraseNeeded(...event),
        onPrompts: (...event) => latest.current.onPrompts(...event),
        onReady: encrypted => latest.current.onReady(encrypted),
        onEnded: reason => latest.current.onEnded(reason)
      })(socket, screen),
    []
  )
  const keyboardLayout = options?.keyboardLayout
  const effects = options?.effects
  const remoteDesktop = useMemo(
    () => ({ credentials: () => rdpCredentials.current, keyboardLayout, effects }),
    [keyboardLayout, effects]
  )
  /** The address of the next session, once a sign-in that has to come first is there. */
  const open = async (signal: AbortSignal): Promise<string> => {
    if (asksFirst && !rdpCredentials.current) {
      ask({ name: 'sign-in' })
      return untilAnswered()
    }
    const askSignIn = typed.current || asksPerson
    const { url, signIn: saved } = await createSession(signal, { askSignIn })
    if (protocol === 'rdp' && !askSignIn) {
      if (!saved) {
        setFailedSignIn(usedSignIn)
        ask({ name: 'sign-in' })
        return untilAnswered()
      }
      rdpCredentials.current = { ...saved, domain: saved.domain || undefined }
    }
    return url
  }

  const showOffer = async () => {
    try {
      const known = await readIdentity()
      setOffer(known)
      setAsking(true)
      return known.offered !== null
    } catch (error) {
      failure.toast(t('identity.readFailed'), error)
      return true
    }
  }
  /** Someone may have answered already. Only a click connects again then, so this never goes round by itself. */
  const compare = async () => {
    if (!(await showOffer())) goOn()
  }
  const trust = async (fingerprint: string) => {
    try {
      await onTrust(fingerprint)
    } catch (error) {
      if (!orchestratorRefusal(error)?.endsWith('_not_offered')) throw error
      // The offer is too old. The next attempt shows what the computer offers now.
    }
    setOffer(null)
    goOn()
  }

  const handleClosure = (closure: ConsoleClosure | null) => {
    if (closure) {
      setUnencrypted(false)
      if (isRefusal(closure) && !typed.current) setFailedSignIn(usedSignIn)
      if (!keepsSignIn(closure)) forgetSignIn()
    }
    if (isRefusal(closure)) {
      setRefusal(closure)
      ask({ name: 'sign-in' })
    }
    if (closure === 'identity_changed') {
      // The dialog waits for the offer that this attempt met.
      setOffer(null)
      ask({ name: 'identity' })
      if (asksAtOnce) void showOffer()
    }
    if (closure === 'revoked') onWithdrawn?.()
  }

  const openQuestion = () => setAsking(true)
  /** Offered while nothing is open. Without it a saved sign-in would always be used. */
  const anotherSignIn: StateViewAction | undefined =
    chooseSignIn && !asksPerson && asksAtOnce
      ? { label: t('signIn.another'), variant: 'secondary', onClick: () => ask({ name: 'sign-in' }) }
      : undefined
  const start = () => (asksFirst ? ask({ name: 'sign-in' }) : goOn())
  const [answeredRequest, setAnsweredRequest] = useState(connectRequest)
  if (answeredRequest !== connectRequest) {
    setAnsweredRequest(connectRequest)
    if (question?.name === 'start') start()
    else if (question) openQuestion()
  }
  const takeSignIn = (account: TypedSignIn, saved = account) => {
    // Nothing opened with this one yet.
    opened.current = false
    typed.current = true
    typedFor.current = command
    toSave.current = chooseSignIn && saves ? { typed: saved, command, replaces: replacedSignIn } : null
    setRefusal(null)
    setCommandChanged(false)
    goOn()
  }
  const signInRdp = (account: RdpCredentials) => {
    rdpCredentials.current = account
    takeSignIn(account)
  }
  const signInOverSocket = (account: SocketCredentials, savesPassphrase = true) => {
    credentials.current = account
    once.current = account.privateKey !== undefined
    takeSignIn(account, savesPassphrase ? account : { ...account, passphrase: undefined })
    if (question?.name === 'sign-in') question.answer?.(account)
  }
  /** Uses a saved sign-in from now on and connects with it, or forgets the one in use and lets the person type. */
  const applySaved = async (chosen: string | null) => {
    if (!chooseSignIn) return
    // A connection that asks for one takes only what is typed. The next one signs in with the chosen one.
    setQuestion({ name: 'sign-in' })
    try {
      await chooseSignIn(chosen, command)
    } catch (error) {
      failure.toast(t(chosen === null ? 'signIn.notForgotten' : 'signIn.notChosen'), error)
      return
    }
    forgetSignIn()
    setChoice(current => ({ ...current, used: chosen }))
    setFailedSignIn(null)
    setRefusal(null)
    setCommandChanged(false)
    setSaves(false)
    if (chosen !== null) goOn()
  }
  /** Runs once the screen opened. Saves what was typed for it, if the person chose that and the computer checked it. */
  const saveAccepted = async (isChecked: boolean) => {
    const accepted = toSave.current
    toSave.current = null
    if (!accepted || !chooseSignIn) return
    setSaves(false)
    if (!accepted.typed || !isChecked) {
      toast({ title: t('saveSignIn.failed'), description: t('saveSignIn.unchecked'), variant: 'warning' })
      return
    }
    try {
      const used = await saveTypedSignIn(queryClient, accepted.typed, {
        protocol,
        connection: name,
        replaces: accepted.replaces,
        choose: chosen => chooseSignIn(chosen, accepted.command)
      })
      setChoice(current => ({ ...current, used }))
      setFailedSignIn(null)
      // The saved one signs in from now on, also after a lost connection.
      if (typed.current && opened.current) {
        forgetSignIn()
        opened.current = true
      }
      toast({ title: t('saveSignIn.saved'), variant: 'success' })
    } catch (error) {
      failure.toast(t('saveSignIn.failed'), error)
    }
  }

  const identityKind = protocol === 'ssh' ? 'hostKey' : 'certificate'
  const ownPrompt = (): ConsolePrompt | null => {
    switch (question?.name) {
      case 'start':
        return {
          name: 'start',
          title: texts.disconnected,
          actions: [{ label: t('connect'), onClick: start }, ...(anotherSignIn ? [anotherSignIn] : [])]
        }
      case 'sign-in':
        return {
          name: 'sign-in',
          title: refusal ? texts.closed(refusal) : t('signIn.waiting', { name }),
          actions: [{ label: t('signIn.open'), variant: 'primary', onClick: openQuestion }],
          live: question.answer !== undefined
        }
      case 'passphrase':
        return {
          name: 'passphrase',
          title: t('signIn.passphraseWaiting', { name }),
          actions: [{ label: t('signIn.passphraseOpen'), variant: 'primary', onClick: openQuestion }],
          live: true
        }
      case 'prompts':
        return {
          name: 'prompts',
          title: t('prompts.waiting', { name }),
          actions: [{ label: t('prompts.open'), variant: 'primary', onClick: openQuestion }],
          live: true
        }
      case 'identity':
        return {
          name: 'identity',
          title: t(`identity.${identityKind}.title`),
          actions: [
            { label: t('identity.open'), onClick: () => void compare() },
            { label: t('identity.retry'), retry: true, onClick: goOn }
          ]
        }
      case undefined:
        return null
    }
  }

  const dialog = (which: Question['name']) => ({
    open: mayAsk && asking && question?.name === which,
    onOpenChange: setAsking
  })
  const signInDialog = {
    ...dialog('sign-in'),
    onOpenChange: (opens: boolean) => {
      setAsking(opens)
      // The person keeps the saved sign-in after all.
      if (!opens && question?.name === 'sign-in' && !question.answer && !asksPerson) setQuestion({ name: 'start' })
    },
    title: t('signIn.title', { name }),
    refusal: refusal && texts.closed(refusal),
    save: chooseSignIn && { checked: saves, onCheckedChange: setSaves, replaces: replacedSignIn !== null },
    saved: chooseSignIn && {
      signIns: fitting,
      used: usedSignIn,
      // Not after a rejection, for a command that the person does not know yet, or in place of the one in use.
      first: usedSignIn === null && !refusal && !commandChanged && fitting.length === 1 ? fitting[0].id : null,
      onUse: applySaved
    }
  }
  const identityDialog = dialog('identity')

  return {
    /** Takes a session, and answers with its address. It asks for what has to come first, and never answers then. */
    open,
    /** Signs in over the socket of a VNC or SSH session. */
    signIn: protocol === 'rdp' ? undefined : signIn,
    remoteDesktop: protocol === 'rdp' ? remoteDesktop : undefined,
    signingIn,
    unencrypted,
    prompt: ownPrompt(),
    anotherSignIn,
    mayReconnect: () => opened.current && !once.current,
    onOpened: (signInChecked?: boolean) => {
      opened.current = true
      // The orchestrator signs in to the others, and opens nothing that was rejected.
      void saveAccepted(protocol !== 'rdp' || signInChecked === true)
    },
    onClosure: handleClosure,
    onDisconnect: () => {
      forgetSignIn()
      setSaves(false)
      setRefusal(null)
      setCommandChanged(false)
      setUnencrypted(false)
      setAsking(false)
      setQuestion(asksFirst ? { name: 'sign-in' } : null)
    },
    dialogs: (
      <>
        {protocol === 'rdp' ? (
          <SignInDialog
            {...signInDialog}
            description={t(chooseSignIn ? 'saveSignIn.account' : 'signIn.rdpDescription')}
            domainHint={t('signIn.domainHint')}
            username={username}
            onSignIn={signInRdp}
          />
        ) : null}
        {protocol === 'vnc' ? (
          <VncSignInDialog
            {...signInDialog}
            description={t(chooseSignIn ? 'saveSignIn.vnc' : 'signIn.vncDescription')}
            onSignIn={signInOverSocket}
          />
        ) : null}
        {protocol === 'ssh' ? (
          <>
            <SshSignInDialog
              {...signInDialog}
              description={t(chooseSignIn ? 'saveSignIn.account' : 'signIn.sshDescription')}
              keyProblem={keyProblem}
              command={command}
              commandChanged={commandChanged}
              username={username}
              onSignIn={signInOverSocket}
            />
            <PassphraseDialog
              {...dialog('passphrase')}
              asked={question?.name === 'passphrase' ? question : null}
              title={t('signIn.title', { name })}
              onAnswer={passphrase => {
                goOn()
                if (question?.name === 'passphrase') question.answer(passphrase)
              }}
            />
            <PromptsDialog
              {...dialog('prompts')}
              prompts={question?.name === 'prompts' ? question.prompts : null}
              onAnswer={answers => {
                goOn()
                if (question?.name === 'prompts') question.answer(answers)
              }}
            />
          </>
        ) : null}
        <IdentityDialog
          {...identityDialog}
          open={identityDialog.open && Boolean(offer?.offered)}
          title={t(`identity.${identityKind}.title`)}
          description={t(`identity.${identityKind}.description`)}
          identity={offer?.offered ? offer : null}
          onTrust={trust}
        />
      </>
    )
  }
}
