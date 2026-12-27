'use client'

import { useRef, useState, type ChangeEvent } from 'react'
import { remoteDesktopLimits } from '@rebroid/core/contracts/remote-desktop-values'
import { useTranslations } from 'next-intl'
import { FileUploadField } from '@/components/ui/file-upload-field'
import { FormField } from '@/components/ui/form-field'
import { Notice } from '@/components/ui/notice'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { readPrivateKeyFile } from '@/shared/ui/connection-access/private-key-file'
import { signInMethods, type SignInMethod } from '@/shared/ui/connection-access/sign-in-draft'
import { PlainInput, SecretInput } from './credential-inputs'
import { QuestionDialog, type QuestionProps } from './question-dialog'
import { SignInForm, valueOf, type KnownUsername, type SignInProps } from './sign-in-dialog'
import type { SocketCredentials } from './sign-in-exchange'

/**
 * Why the last private key could not be used; the computer heard nothing of it. With `passphrase` the key and the user
 * name come back, so that only the passphrase is typed again. `number` tells one attempt from the next.
 */
export type KeyProblem = { number: number } & (
  { problem: 'key' } | { problem: 'passphrase'; username: string; privateKey: string }
)

type SshSignInProps = KnownUsername & {
  keyProblem: KeyProblem | null
  /** Runs with the sign-in instead of the user's shell. Empty for the shell. */
  command: string
  /** It is not the one that the person knew, or that their last sign-in was for. */
  commandChanged: boolean
  onSignIn: (credentials: SocketCredentials) => void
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
 * Asks for a user of an SSH server, with a password or a private key. The key is for this one connection, or saved.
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
  const kept = keyProblem?.problem === 'passphrase' ? keyProblem : null
  const [keyName, setKeyName] = useState(kept ? t('keyKept') : '')
  const [keyError, setKeyError] = useState<'keyMissing' | 'keyTooLarge' | 'keyInvalid' | null>(null)
  const username = useRef<HTMLInputElement>(null)
  const password = useRef<HTMLInputElement>(null)
  const passphrase = useRef<HTMLInputElement>(null)
  /** The text of the chosen file. */
  const privateKey = useRef(kept?.privateKey ?? '')

  const chooseKey = async ({ currentTarget }: ChangeEvent<HTMLInputElement>) => {
    const file = currentTarget.files?.[0]
    privateKey.current = ''
    setKeyName(file?.name ?? '')
    setKeyError(null)
    if (!file) return
    const read = await readPrivateKeyFile(file)
    // Another file was chosen meanwhile.
    if (currentTarget.files?.[0] !== file) return
    if ('text' in read) privateKey.current = read.text
    else setKeyError(read.problem)
  }

  const keyErrorText = () => {
    if (keyError) return t(keyError)
    // It was about the key before the one that is chosen now.
    return keyProblem?.problem === 'key' && !keyName ? t('keyUnusable') : undefined
  }
  const submit = () => {
    const credentials: SocketCredentials = { username: valueOf(username).trim() }
    if (method === 'key') {
      if (!privateKey.current) {
        setKeyError(current => current ?? 'keyMissing')
        return null
      }
      credentials.privateKey = privateKey.current
      credentials.passphrase = valueOf(passphrase) || undefined
      privateKey.current = ''
      setKeyName('')
    } else credentials.password = valueOf(password) || undefined
    return () => onSignIn(credentials)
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
          defaultValue={kept?.username ?? knownUsername}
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
          <FormField
            layout='vertical'
            label={t('key')}
            description={form.save?.checked ? undefined : t('keyHint')}
            error={keyErrorText()}
          >
            <FileUploadField
              aria-label={t('key')}
              filenameLabel={keyName || t('keyNone')}
              onChange={event => void chooseKey(event)}
            />
          </FormField>
          <FormField
            key='passphrase'
            layout='vertical'
            label={t('passphrase')}
            description={t('passphraseHint')}
            error={kept ? t('passphraseWrong') : undefined}
          >
            <SecretInput
              ref={passphrase}
              maxLength={remoteDesktopLimits.password}
            />
          </FormField>
        </>
      )}
    </SignInForm>
  )
}
