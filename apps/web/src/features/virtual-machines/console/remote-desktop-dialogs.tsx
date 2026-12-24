'use client'

import { useRef, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { DialogHeader } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle
} from '@/components/ui/responsive-dialog'
import { useDialogPayload } from '@/hooks/use-dialog-payload'
import { useFailureText } from '@/hooks/use-failure-text'
import type { RdpCredentials } from '@/shared/ui/console-player/console-screen-props'
import type { MachineRdpCertificate } from '@rebroid/core/virtual-machines/console'

type QuestionProps = { open: boolean; onOpenChange: (open: boolean) => void }

const Question = ({
  children,
  ...dialog
}: QuestionProps & { onOpenChangeComplete?: (open: boolean) => void; children: ReactNode }) => (
  <ResponsiveDialog {...dialog}>
    <ResponsiveDialogContent dialogClassName='max-w-md'>
      <ResponsiveDialogBody>{children}</ResponsiveDialogBody>
    </ResponsiveDialogContent>
  </ResponsiveDialog>
)

const Heading = ({ title, description }: { title: string; description: string }) => (
  <DialogHeader>
    <ResponsiveDialogTitle>{title}</ResponsiveDialogTitle>
    <ResponsiveDialogDescription>{description}</ResponsiveDialogDescription>
  </DialogHeader>
)

/** Asks for an account of the guest. The fields have no names and hold no state, so nothing keeps what was typed. */
export const SignInDialog = ({
  refusal,
  onSignIn,
  ...question
}: QuestionProps & {
  /** Why the guest turned the last sign-in away. */
  refusal: string | null
  onSignIn: (credentials: RdpCredentials) => void
}) => (
  <Question {...question}>
    <SignInForm
      refusal={refusal}
      onSignIn={onSignIn}
    />
  </Question>
)

const SignInForm = ({
  refusal,
  onSignIn
}: {
  refusal: string | null
  onSignIn: (credentials: RdpCredentials) => void
}) => {
  const t = useTranslations('virtualMachines.console.remote.signIn')
  const username = useRef<HTMLInputElement>(null)
  const password = useRef<HTMLInputElement>(null)
  const domain = useRef<HTMLInputElement>(null)
  return (
    <form
      className='grid gap-4'
      autoComplete='off'
      onSubmit={event => {
        event.preventDefault()
        const credentials = {
          username: username.current?.value.trim() ?? '',
          password: password.current?.value ?? '',
          domain: domain.current?.value.trim() || undefined
        }
        // The dialog stays in the document while it closes.
        event.currentTarget.reset()
        onSignIn(credentials)
      }}
    >
      <Heading
        title={t('title')}
        description={t('description')}
      />
      {refusal ? (
        <Notice
          tone='danger'
          description={refusal}
        />
      ) : null}
      <FormField
        layout='vertical'
        label={t('username')}
      >
        <Input
          ref={username}
          required
          autoComplete='off'
          autoCapitalize='off'
          spellCheck={false}
        />
      </FormField>
      <FormField
        layout='vertical'
        label={t('password')}
      >
        <Input
          ref={password}
          type='password'
          // Browsers fill in the account of Rebroid itself for `off`.
          autoComplete='new-password'
        />
      </FormField>
      <FormField
        layout='vertical'
        label={t('domain')}
        description={t('domainHint')}
      >
        <Input
          ref={domain}
          autoComplete='off'
          autoCapitalize='off'
          spellCheck={false}
        />
      </FormField>
      <DialogActions submitLabel={t('connect')} />
    </form>
  )
}

/** Asks before Remote Desktop opens beside a workflow that uses the machine. */
export const WorkflowDialog = ({ onConnect, ...question }: QuestionProps & { onConnect: () => void }) => {
  const t = useTranslations('virtualMachines.console.remote.workflow')
  return (
    <Question {...question}>
      <Heading
        title={t('title')}
        description={t('description')}
      />
      <DialogActions
        submitLabel={t('connect')}
        onSubmit={onConnect}
      />
    </Question>
  )
}

/** Pairs of digits, as other clients show a fingerprint, so two of them can be compared. */
const readable = (fingerprint: string) => fingerprint.toUpperCase().match(/../g)?.join(':') ?? fingerprint

const Fingerprint = ({ label, value }: { label: string; value: string }) => (
  <div className='grid gap-1'>
    <dt className='text-xs text-foreground-muted'>{label}</dt>
    <dd className='font-mono text-xs leading-relaxed [overflow-wrap:anywhere]'>{readable(value)}</dd>
  </div>
)

/** Shows the certificate Rebroid knows and the one the guest offers instead, and asks which one is right. */
export const CertificateDialog = ({
  certificate,
  onTrust,
  ...question
}: QuestionProps & {
  /** Null unless the guest offers another one than the pinned. */
  certificate: MachineRdpCertificate | null
  /** Trusts the offered one. Rejects when that failed. */
  onTrust: (fingerprint: string) => Promise<void>
}) => {
  const t = useTranslations('virtualMachines.console.remote.certificate')
  const failure = useFailureText()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const { payload, onOpenChangeComplete } = useDialogPayload(certificate)
  const { pinned = null, offered = null } = payload ?? {}
  const trust = async () => {
    if (!offered) return
    setPending(true)
    setError(null)
    try {
      await onTrust(offered)
    } catch (caught) {
      setError(caught)
    } finally {
      setPending(false)
    }
  }
  return (
    <Question
      {...question}
      onOpenChangeComplete={onOpenChangeComplete}
    >
      <Heading
        title={t('title')}
        description={t('description')}
      />
      <dl className='grid gap-3'>
        {pinned ? (
          <Fingerprint
            label={t('pinned')}
            value={pinned}
          />
        ) : null}
        {offered ? (
          <Fingerprint
            label={t('offered')}
            value={offered}
          />
        ) : null}
      </dl>
      {error ? (
        <Notice
          tone='danger'
          description={failure.message(error)}
        />
      ) : null}
      <DialogActions
        submitLabel={t('trust')}
        disabled={!offered}
        pending={pending}
        onSubmit={() => void trust()}
      />
    </Question>
  )
}
