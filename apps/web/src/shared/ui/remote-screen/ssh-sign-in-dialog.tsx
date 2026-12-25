'use client'

import { useRef, useState, type ChangeEvent } from 'react'
import { remoteDesktopLimits } from '@rebroid/core/contracts/remote-desktop-values'
import { useTranslations } from 'next-intl'
import { FileUploadField } from '@/components/ui/file-upload-field'
import { FormField } from '@/components/ui/form-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { QuestionDialog, type QuestionProps } from './question-dialog'
import { PlainInput, SecretInput, SignInForm, valueOf, type SignInProps } from './sign-in-dialog'
import type { SocketCredentials } from './sign-in-exchange'

const signInMethods = ['password', 'key'] as const
type SignInMethod = (typeof signInMethods)[number]

/** A key in PEM or OpenSSH form, or one of PuTTY. A public key beside it is an easy mistake. */
const privateKeyHeader = /PRIVATE KEY|^PuTTY-User-Key-File/

/**
 * Why the last private key could not be used; the computer heard nothing of it. With `passphrase` the key and the user
 * name come back, so that only the passphrase is typed again. `number` tells one attempt from the next.
 */
export type KeyProblem = { number: number } & (
  { problem: 'key' } | { problem: 'passphrase'; username: string; privateKey: string }
)

type SshSignInProps = {
  keyProblem: KeyProblem | null
  onSignIn: (credentials: SocketCredentials) => void
}

/** Asks for a user of an SSH server, with a password or with a private key for this one connection. */
export const SshSignInDialog = ({ open, onOpenChange, ...form }: SignInProps & SshSignInProps) => (
  <QuestionDialog
    open={open}
    onOpenChange={onOpenChange}
  >
    <SshForm
      // The dialog may still be closing when the answer comes, and starts over with what comes back.
      key={form.keyProblem?.number}
      {...form}
    />
  </QuestionDialog>
)

const SshForm = ({ keyProblem, onSignIn, ...form }: Omit<SignInProps, keyof QuestionProps> & SshSignInProps) => {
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
    if (file.size > remoteDesktopLimits.privateKey) {
      setKeyError('keyTooLarge')
      return
    }
    const text = await file.text().catch(() => '')
    // Another file was chosen meanwhile.
    if (currentTarget.files?.[0] !== file) return
    if (privateKeyHeader.test(text)) privateKey.current = text
    else setKeyError('keyInvalid')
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
    >
      <FormField
        layout='vertical'
        label={t('username')}
      >
        <PlainInput
          ref={username}
          defaultValue={kept?.username}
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
            maxLength={remoteDesktopLimits.password}
          />
        </FormField>
      ) : (
        <>
          <FormField
            layout='vertical'
            label={t('key')}
            description={t('keyHint')}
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
