'use client'

import { remoteDesktopLimits, type RemoteDesktopProtocol } from '@rebroid/core/contracts/remote-desktop-values'
import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { displayNameLength } from '@/shared/model/input-limits'
import { PlainInput, SecretInput } from '@/shared/ui/remote-screen/credential-inputs'
import { KeyFileField } from './key-file-field'
import { isEncryptedKey } from './key-files'
import { signInFieldsFor, signInMethods, signInName, type SignInDraft, type SignInField } from './sign-in-draft'
import type { SavedSignIn } from '@rebroid/core/contracts/saved-sign-ins'

/** The fields of a sign-in that is saved. With a protocol it shows only what that one signs in with, and the caller chooses the method. */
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
  const keeps = saved?.secret === method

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
      {fields.key && protocol === undefined ? (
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
          <KeyFileField
            kind='key'
            hint={keeps ? t('keyKept') : undefined}
            error={invalid.includes('privateKey') ? t('keyMissing') : undefined}
            required={!keeps}
            disabled={disabled}
            onChange={privateKey => onChange({ privateKey, passphrase: '' })}
          />
          {isEncryptedKey(draft.privateKey) ? (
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
          {draft.privateKey ? (
            <KeyFileField
              kind='certificate'
              hint={t('certificateHint')}
              disabled={disabled}
              onChange={certificate => onChange({ certificate })}
            />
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
