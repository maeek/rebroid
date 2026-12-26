'use client'

import { useState, type ChangeEvent } from 'react'
import { remoteDesktopLimits, type RemoteDesktopProtocol } from '@rebroid/core/contracts/remote-desktop-values'
import { useTranslations } from 'next-intl'
import { FileUploadField } from '@/components/ui/file-upload-field'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { displayNameLength } from '@/shared/model/input-limits'
import { PlainInput, SecretInput } from '@/shared/ui/remote-screen/credential-inputs'
import { readPrivateKeyFile, type KeyFileProblem } from './private-key-file'
import { signInFieldsFor, signInMethods, signInName, type SignInDraft, type SignInField } from './sign-in-draft'
import type { SavedSignIn } from '@rebroid/core/contracts/saved-sign-ins'

/** The fields of a sign-in that is saved. With a protocol it shows only what that one signs in with. */
export const SignInFields = ({
  draft,
  onChange,
  invalid,
  protocol,
  saved,
  fallbackName,
  disabled = false
}: {
  draft: SignInDraft
  onChange: (part: Partial<SignInDraft>) => void
  invalid: readonly SignInField[]
  protocol?: RemoteDesktopProtocol
  /** The sign-in that is being changed. */
  saved?: SavedSignIn
  /** The name while neither a name nor a user name was typed. */
  fallbackName?: string
  disabled?: boolean
}) => {
  const t = useTranslations('signIns.fields')
  const fields = signInFieldsFor(protocol)
  const method = fields.key ? draft.method : 'password'
  const [keyName, setKeyName] = useState('')
  const [keyProblem, setKeyProblem] = useState<KeyFileProblem | null>(null)
  const keeps = saved?.secret === method

  const chooseKey = async ({ currentTarget }: ChangeEvent<HTMLInputElement>) => {
    const file = currentTarget.files?.[0]
    onChange({ privateKey: '' })
    setKeyName(file?.name ?? '')
    setKeyProblem(null)
    if (!file) return
    const read = await readPrivateKeyFile(file)
    // Another file was chosen meanwhile.
    if (currentTarget.files?.[0] !== file) return
    if ('text' in read) onChange({ privateKey: read.text })
    else setKeyProblem(read.problem)
  }
  const keyError = () => {
    if (keyProblem) return t(keyProblem)
    return invalid.includes('privateKey') ? t('keyMissing') : undefined
  }

  return (
    <>
      {fields.username ? (
        <FormField
          layout='vertical'
          label={t('username')}
          hint={protocol === undefined ? t('usernameHint') : undefined}
          error={invalid.includes('username') ? t('usernameMissing') : undefined}
          required={protocol !== undefined}
        >
          <PlainInput
            maxLength={remoteDesktopLimits.username}
            disabled={disabled}
            value={draft.username}
            onChange={event => onChange({ username: event.target.value })}
          />
        </FormField>
      ) : null}
      {fields.key ? (
        <SegmentedControl
          aria-label={t('method')}
          className='justify-self-start'
          value={method}
          disabled={disabled}
          options={signInMethods.map(value => ({ value, label: t(`methods.${value}`) }))}
          onValueChange={next => onChange({ method: next })}
        />
      ) : null}
      {method === 'password' ? (
        <FormField
          key='password'
          layout='vertical'
          label={t('password')}
          hint={keeps ? t('passwordKept') : undefined}
          error={invalid.includes('password') ? t('passwordMissing') : undefined}
          required={!keeps}
        >
          <SecretInput
            maxLength={remoteDesktopLimits.password}
            disabled={disabled}
            value={draft.password}
            onChange={event => onChange({ password: event.target.value })}
          />
        </FormField>
      ) : (
        <>
          <FormField
            layout='vertical'
            label={t('key')}
            hint={keeps ? t('keyKept') : undefined}
            error={keyError()}
            required={!keeps}
          >
            <FileUploadField
              aria-label={t('key')}
              filenameLabel={keyName || t('keyNone')}
              disabled={disabled}
              onChange={event => void chooseKey(event)}
            />
          </FormField>
          {draft.privateKey ? (
            <FormField
              key='passphrase'
              layout='vertical'
              label={t('passphrase')}
              hint={t('passphraseHint')}
            >
              <SecretInput
                maxLength={remoteDesktopLimits.password}
                disabled={disabled}
                value={draft.passphrase}
                onChange={event => onChange({ passphrase: event.target.value })}
              />
            </FormField>
          ) : null}
        </>
      )}
      {fields.domain && method === 'password' ? (
        <FormField
          layout='vertical'
          label={t('domain')}
          hint={t(protocol === undefined ? 'domainAnyHint' : 'domainHint')}
        >
          <PlainInput
            maxLength={remoteDesktopLimits.domain}
            disabled={disabled}
            value={draft.domain}
            onChange={event => onChange({ domain: event.target.value })}
          />
        </FormField>
      ) : null}
      <FormField
        layout='vertical'
        label={t('name')}
        hint={t('nameHint')}
        error={invalid.includes('name') ? t('nameInvalid', displayNameLength) : undefined}
        required
      >
        <Input
          autoComplete='off'
          maxLength={displayNameLength.max}
          disabled={disabled}
          value={signInName(draft, fallbackName)}
          onChange={event => onChange({ name: event.target.value })}
        />
      </FormField>
    </>
  )
}
