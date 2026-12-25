'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { DialogActions } from '@/components/ui/dialog-actions'
import { Notice } from '@/components/ui/notice'
import { useFailureText } from '@/hooks/use-failure-text'
import { readableFingerprint } from './fingerprint'
import { QuestionDialog, QuestionHeading, type QuestionProps } from './question-dialog'

/** The certificate or host key that Rebroid trusts at an address, and another one that answered there. */
export type RemoteIdentity = { pinned: string | null; offered: string | null }

const Fingerprint = ({ label, value }: { label: string; value: string }) => (
  <div className='grid gap-1'>
    <dt className='text-xs text-foreground-muted'>{label}</dt>
    <dd className='font-mono text-xs leading-relaxed [overflow-wrap:anywhere]'>{readableFingerprint(value)}</dd>
  </div>
)

/**
 * Shows the fingerprint Rebroid knows and the one that is offered instead, and asks which one is right. An open dialog
 * keeps what it shows: another offer that is read meanwhile must not take its place just before the click that trusts it.
 */
export const IdentityDialog = ({
  title,
  description,
  identity,
  onTrust,
  ...question
}: QuestionProps & {
  title: string
  description: string
  /** Null unless another one than the pinned is offered. */
  identity: RemoteIdentity | null
  /** Trusts the offered one. Rejects when that failed. */
  onTrust: (fingerprint: string) => Promise<void>
}) => {
  const t = useTranslations('remoteScreen.identity')
  const failure = useFailureText()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const { open } = question
  const [wasOpen, setWasOpen] = useState(false)
  /** Stays while the dialog closes, so that it does not empty. */
  const [shown, setShown] = useState<RemoteIdentity | null>(null)
  /** The person trusted what shows. When the question stays open, it is about another offer. */
  const [answered, setAnswered] = useState(false)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setShown(identity)
      setAnswered(false)
      setError(null)
    }
  } else if (open && identity && identity.offered !== shown?.offered && (!shown || answered)) {
    setShown(identity)
    setAnswered(false)
  }
  const { pinned = null, offered = null } = shown ?? {}
  const trust = async () => {
    if (!offered) return
    setPending(true)
    setError(null)
    try {
      await onTrust(offered)
      setAnswered(true)
    } catch (caught) {
      setError(caught)
    } finally {
      setPending(false)
    }
  }
  return (
    <QuestionDialog {...question}>
      <QuestionHeading
        title={title}
        description={description}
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
    </QuestionDialog>
  )
}
