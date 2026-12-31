'use client'

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { Notice } from '@/components/ui/notice'
import { useAction } from '@/hooks/use-action'
import { useFailureText } from '@/hooks/use-failure-text'
import { useFormatters } from '@/lib/use-formatters'
import { deleteSignIn, savedSignInsQuery, saveSignIn } from '@/shared/ui/connection-access/saved-sign-ins-query'
import { newSignInDraft, readSignInDraft, signInDraftOf } from '@/shared/ui/connection-access/sign-in-draft'
import { SignInFields } from '@/shared/ui/connection-access/sign-in-fields'
import { SettingsBlock, SettingsItem, SettingsSection } from '@/shared/ui/settings/settings-layout'
import type { SavedSignIn } from '@rebroid/core/contracts/saved-sign-ins'

const SignInForm = ({ saved, onSaved }: { saved?: SavedSignIn; onSaved: () => void }) => {
  const t = useTranslations('signIns.manage')
  const [draft, setDraft] = useState(() => (saved ? signInDraftOf(saved) : newSignInDraft))
  const [submitted, setSubmitted] = useState(false)
  const { run, pending, failure, clearFailure } = useAction()
  const { input, invalid } = readSignInDraft(draft, { saved })

  const submit = async () => {
    setSubmitted(true)
    clearFailure()
    if (invalid.length > 0) return
    await run(async () => {
      await saveSignIn(input, saved?.id)
      onSaved()
    })
  }
  return (
    <DialogForm
      submitLabel={t('save')}
      pendingLabel={t('saving')}
      pending={pending}
      failure={failure}
      failureTitle={t('failed')}
      onSubmit={() => void submit()}
    >
      <SignInFields
        draft={draft}
        onChange={part => setDraft(current => ({ ...current, ...part }))}
        invalid={submitted ? invalid : []}
        saved={saved}
        disabled={pending}
      />
    </DialogForm>
  )
}

/** The sign-ins that the account saved for its remote desktops and for the connections of virtual machines. */
export const SavedSignInsSection = () => {
  const t = useTranslations('signIns.manage')
  const failure = useFailureText()
  const formatters = useFormatters()
  const [now] = useState(() => Date.now())
  const queryClient = useQueryClient()
  const { data, error, isFetching, refetch } = useQuery(savedSignInsQuery)
  const [editing, setEditing] = useState<{ signIn?: SavedSignIn; open: boolean } | null>(null)
  const [deleting, setDeleting] = useState<SavedSignIn | null>(null)
  const deletion = useAction()
  const close = () => setEditing(current => current && { ...current, open: false })
  const reload = () => queryClient.invalidateQueries({ queryKey: savedSignInsQuery.queryKey })

  const remove = async () => {
    if (!deleting) return
    await deletion.run(async () => {
      await deleteSignIn(deleting.id)
      setDeleting(null)
      await reload()
    })
  }
  /** What the sign-in uses, and what makes a connection with it wait or fail. */
  const secretTexts = ({ secret, certificate, asksPassphrase }: SavedSignIn) => {
    if (secret !== 'key') return [t(secret === 'password' ? 'withPassword' : 'withoutSecret')]
    const texts = [t(certificate ? 'withCertificate' : 'withKey')]
    if (certificate?.validUntil) {
      const expired = Date.parse(certificate.validUntil) <= now
      texts.push(
        t(expired ? 'certificateExpired' : 'validUntil', { date: formatters.dateTime(certificate.validUntil) })
      )
    }
    if (asksPassphrase) texts.push(t('asksPassphrase'))
    return texts
  }

  return (
    <SettingsSection
      title={t('title')}
      description={t('description')}
      actions={
        <Button
          type='button'
          variant='secondary'
          disabled={!data}
          onClick={() => setEditing({ open: true })}
        >
          {t('add')}
        </Button>
      }
    >
      {error && !data ? (
        <SettingsBlock>
          <Notice
            tone='warning'
            title={t('readFailed')}
            description={failure.message(error)}
            retry={{ onRetry: () => void refetch(), pending: isFetching }}
          />
        </SettingsBlock>
      ) : null}
      {data?.signIns.length === 0 ? (
        <SettingsBlock>
          <p className='text-sm text-foreground-muted'>{t('empty')}</p>
        </SettingsBlock>
      ) : null}
      {data?.signIns.map(signIn => (
        <SettingsItem
          key={signIn.id}
          title={<span className='break-words'>{signIn.name}</span>}
          description={[[signIn.domain, signIn.username].filter(Boolean).join('\\'), ...secretTexts(signIn)]
            .filter(Boolean)
            .join(' · ')}
        >
          <Button
            type='button'
            variant='ghost'
            aria-label={t('editNamed', { name: signIn.name })}
            onClick={() => setEditing({ signIn, open: true })}
          >
            {t('edit')}
          </Button>
          <Button
            type='button'
            variant='danger-ghost'
            aria-label={t('deleteNamed', { name: signIn.name })}
            onClick={() => {
              deletion.clearFailure()
              setDeleting(signIn)
            }}
          >
            {t('delete')}
          </Button>
        </SettingsItem>
      ))}
      {editing ? (
        <FormDialog
          open={editing.open}
          onOpenChange={open => {
            if (!open) close()
          }}
          onClosed={() => setEditing(null)}
          title={editing.signIn ? t('editTitle', { name: editing.signIn.name }) : t('addTitle')}
          description={t(editing.signIn ? 'editDescription' : 'addDescription')}
        >
          <SignInForm
            saved={editing.signIn}
            onSaved={() => {
              close()
              void reload()
            }}
          />
        </FormDialog>
      ) : null}
      <ConfirmMutationDialog
        open={deleting !== null}
        title={t('deleteTitle', { name: deleting?.name ?? '' })}
        description={t('deleteDescription')}
        confirmLabel={t('delete')}
        pendingLabel={t('deleting')}
        pending={deletion.pending}
        error={deletion.failure?.message}
        onConfirm={() => void remove()}
        onOpenChange={open => {
          if (!open && !deletion.pending) setDeleting(null)
        }}
      />
    </SettingsSection>
  )
}
