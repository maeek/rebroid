'use client'

import type { ReactNode } from 'react'
import { externalDeviceChallengePath } from '@rebroid/core/android/android-device'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { ConnectionButton } from './connection-button'
import styles from './connection-setup.module.css'
import { VerificationCodeInput } from './verification-code-input'
import type { DeviceConnection } from './use-device-connection'

const code = (chunks: ReactNode) => <code>{chunks}</code>

const useCodeStatus = ({ pending, phoneCode: { delivery } }: DeviceConnection) => {
  const tc = useTranslations('applications.externalDevices.connection')
  if (pending === 'verify') return tc('codeStatus.verifying')
  if (pending === 'send-code') return tc('codeStatus.sending')
  return delivery ? tc(`codeStatus.${delivery}`) : ''
}

/** The code that a notification on the phone shows. */
export const PhoneCodeForm = ({ connection }: { connection: DeviceConnection }) => {
  const tc = useTranslations('applications.externalDevices.connection')
  const { pending, phoneCode, send } = connection
  const status = useCodeStatus(connection)
  return (
    <form
      className={styles.codeForm}
      onSubmit={event => {
        event.preventDefault()
        phoneCode.retry()
      }}
    >
      <FormField
        label={tc('codeLabel')}
        description={tc('codeDescription')}
        error={phoneCode.error}
        layout='vertical'
      >
        <VerificationCodeInput
          ref={phoneCode.input}
          value={phoneCode.value}
          readOnly={pending === 'verify'}
          onCodeChange={phoneCode.change}
        />
      </FormField>
      <div className={styles.codeFeedback}>
        <span
          role='status'
          className='text-sm text-foreground-muted'
        >
          {status}
        </span>
        {phoneCode.error && (
          <Button
            type='submit'
            variant='outline'
            disabled={Boolean(pending)}
          >
            {tc('tryAgain')}
          </Button>
        )}
        <Button
          type='button'
          variant='ghost'
          size='sm'
          disabled={Boolean(pending)}
          onClick={() => void send({ action: 'send-code' })}
        >
          {tc('resendCode')}
        </Button>
      </div>
    </form>
  )
}

/** Verifies without a notification: from the console of a virtual machine, or with Android's own prompt. */
export const OtherVerificationMethods = ({ connection }: { connection: DeviceConnection }) => {
  const tc = useTranslations('applications.externalDevices.connection')
  const { verification } = connection
  return (
    <details className='text-sm'>
      <summary className='w-fit cursor-pointer text-foreground-muted'>{tc('otherMethods')}</summary>
      <div className='mt-3 grid justify-items-start gap-3'>
        {!verification ? (
          <ConnectionButton
            connection={connection}
            request={{ action: 'instructions' }}
          >
            {tc('showInstructions')}
          </ConnectionButton>
        ) : null}
        {verification?.challenge ? (
          <>
            <p className='break-words'>
              {tc.rich('vmChallenge', { challenge: verification.challenge, path: externalDeviceChallengePath, code })}
            </p>
            <ConnectionButton
              connection={connection}
              request={{ action: 'verify', proof: 'challenge' }}
            >
              {tc('verifyVmChallenge')}
            </ConnectionButton>
          </>
        ) : null}
        {verification?.androidPromptObserved && verification.fingerprint ? (
          <>
            <p className='break-all'>{tc.rich('comparePrompt', { fingerprint: verification.fingerprint, code })}</p>
            <ConnectionButton
              connection={connection}
              request={{ action: 'verify', proof: 'android_prompt' }}
            >
              {tc('confirmPrompt')}
            </ConnectionButton>
          </>
        ) : null}
      </div>
    </details>
  )
}

/** The fingerprint to compare before the connection is approved on the device. */
export const ApprovalFingerprint = ({ fingerprint }: { fingerprint: string }) => {
  const tc = useTranslations('applications.externalDevices.connection')
  return <p className='break-all text-sm'>{tc.rich('compareFingerprint', { fingerprint, code })}</p>
}
