'use client'

import { useRef, useState } from 'react'
import { remoteDesktopLimits, type RemoteDesktopKeyProblem } from '@rebroid/core/contracts/remote-desktop-values'
import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { Notice } from '@/components/ui/notice'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Switch } from '@/components/ui/switch'
import { KeyFileField } from '@/shared/ui/connection-access/key-file-field'
import { isEncryptedKey } from '@/shared/ui/connection-access/key-files'
import { signInMethods, type SignInMethod } from '@/shared/ui/connection-access/sign-in-draft'
import { PlainInput, SecretInput } from './credential-inputs'
import { QuestionDialog, type QuestionProps } from './question-dialog'
import { SignInForm, valueOf, type KnownUsername, type SignInProps } from './sign-in-dialog'
import type { SocketCredentials } from './sign-in-exchange'

/** What was sent last, so that only what is wrong is entered again. The key is empty when a saved sign-in was used. */
type SentKey = { username: string; privateKey: string; certificate: string }

/** Why the last private key could not be used; the computer heard nothing of it. `number` tells one attempt from the next. */
export type KeyProblem = { number: number } & (
  { problem: 'key' } | ({ problem: Exclude<RemoteDesktopKeyProblem, 'key'> } & SentKey)
)

type SshSignInProps = KnownUsername & {
  keyProblem: KeyProblem | null
  /** Runs with the sign-in instead of the user's shell. Empty for the shell. */
  command: string
  /** It is not the one that the person knew, or that their last sign-in was for. */
  commandChanged: boolean
  /** `savesPassphrase` counts only for a sign-in that is saved. */
  onSignIn: (credentials: SocketCredentials, savesPassphrase: boolean) => void
}

/** Shows characters that would hide or reorder a part of the command by their number. */
const visibleCommand = (command: string) =>
  command.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, hidden => `\\u{${hidden.codePointAt(0)?.toString(16)}}`)

const StartCommand = ({ command, label }: { command: string; label: string }) => (
  <dl className='grid gap-1'>
    <dt className='text-sm font-medium'>{label}</dt>
    <dd
      dir='ltr'
      className='rounded-control bg-surface-band p-3 font-mono text-xs leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap'
    >
      {visibleCommand(command)}
    </dd>
  </dl>
)

/**
 * Asks for a user of an SSH server, with a password, or a private key and its certificate. They are for this one
 * connection, or saved.
 * Someone else may have set the start command, which runs as that user, so the form shows it.
 */
export const SshSignInDialog = ({ open, onOpenChange, ...form }: SignInProps & SshSignInProps) => (
  <QuestionDialog
    open={open}
    onOpenChange={onOpenChange}
  >
    <SshForm
      // The dialog may still be closing when the answer comes, and starts over with what comes back. What was typed
      // for one command is not sent for another.
      key={`${form.keyProblem?.number ?? 0} ${form.command}`}
      {...form}
    />
  </QuestionDialog>
)

const SshForm = ({
  keyProblem,
  command,
  commandChanged,
  username: knownUsername,
  onSignIn,
  ...form
}: Omit<SignInProps, keyof QuestionProps> & SshSignInProps) => {
  const t = useTranslations('remoteScreen.signIn')
  const [method, setMethod] = useState<SignInMethod>(keyProblem ? 'key' : 'password')
  const kept = keyProblem && keyProblem.problem !== 'key' && keyProblem.privateKey ? keyProblem : null
  /** The text of the chosen file, or of the one before. */
  const [privateKey, setPrivateKey] = useState(kept?.privateKey ?? '')
  const [certificate, setCertificate] = useState(kept?.problem === 'passphrase' ? kept.certificate : '')
  const [keyMissing, setKeyMissing] = useState(false)
  /** Another number empties the fields of the files. */
  const [sent, setSent] = useState(0)
  const [savesPassphrase, setSavesPassphrase] = useState(false)
  const username = useRef<HTMLInputElement>(null)
  const password = useRef<HTMLInputElement>(null)
  const passphrase = useRef<HTMLInputElement>(null)

  const keyError = () => {
    if (keyMissing) return t('keyMissing')
    return keyProblem?.problem === 'key' ? t('keyUnusable') : undefined
  }
  const certificateError = () => {
    if (keyProblem?.problem === 'certificate') return t('certificateUnusable')
    return keyProblem?.problem === 'certificate-expired' ? t('certificateExpired') : undefined
  }
  const submit = () => {
    const credentials: SocketCredentials = { username: valueOf(username).trim() }
    if (method === 'key') {
      if (!privateKey) {
        setKeyMissing(true)
        return null
      }
      credentials.privateKey = privateKey
      credentials.certificate = certificate || undefined
      credentials.passphrase = valueOf(passphrase) || undefined
      setPrivateKey('')
      setCertificate('')
      setSent(sent + 1)
    } else credentials.password = valueOf(password) || undefined
    return () => onSignIn(credentials, savesPassphrase)
  }

  return (
    <SignInForm
      {...form}
      onSubmit={submit}
      notice={
        <>
          {commandChanged ? (
            <Notice
              tone='warning'
              description={t(command ? 'commandChanged' : 'commandRemoved')}
            />
          ) : null}
          {command ? (
            <StartCommand
              command={command}
              label={t('command')}
            />
          ) : null}
        </>
      }
    >
      <FormField
        layout='vertical'
        label={t('username')}
      >
        <PlainInput
          ref={username}
          defaultValue={kept?.username || knownUsername}
          required
          maxLength={remoteDesktopLimits.username}
        />
      </FormField>
      <SegmentedControl
        aria-label={t('method')}
        className='justify-self-start'
        value={method}
        options={signInMethods.map(value => ({ value, label: t(`methods.${value}`) }))}
        onValueChange={setMethod}
      />
      {method === 'password' ? (
        <FormField
          key='password'
          layout='vertical'
          label={t('password')}
        >
          <SecretInput
            ref={password}
            // An empty one cannot be saved.
            required={form.save?.checked}
            maxLength={remoteDesktopLimits.password}
          />
        </FormField>
      ) : (
        <>
          <KeyFileField
            key={`key ${sent}`}
            kind='key'
            hint={form.save?.checked ? undefined : t('keyHint')}
            keptLabel={kept ? t('keyKept') : undefined}
            // It was about the key before the one that is chosen now.
            error={privateKey ? undefined : keyError()}
            onChange={text => {
              setPrivateKey(text)
              setKeyMissing(false)
            }}
          />
          {isEncryptedKey(privateKey) ? (
            <>
              <FormField
                key='passphrase'
                layout='vertical'
                label={t('passphrase')}
                error={kept?.problem === 'passphrase' ? t('passphraseWrong') : undefined}
              >
                <SecretInput
                  ref={passphrase}
                  required
                  maxLength={remoteDesktopLimits.password}
                />
              </FormField>
              {form.save?.checked ? (
                <FormField
                  layout='horizontal'
                  label={t('savePassphrase')}
                  description={t('savePassphraseHint')}
                >
                  <Switch
                    checked={savesPassphrase}
                    onCheckedChange={setSavesPassphrase}
                  />
                </FormField>
              ) : null}
            </>
          ) : null}
          <KeyFileField
            key={`certificate ${sent}`}
            kind='certificate'
            hint={t('certificateHint')}
            keptLabel={certificate ? t('certificateKept') : undefined}
            error={certificate ? undefined : certificateError()}
            onChange={setCertificate}
          />
        </>
      )}
    </SignInForm>
  )
}
