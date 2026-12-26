'use client'

import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { DialogHeader } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { Notice } from '@/components/ui/notice'
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle
} from '@/components/ui/responsive-dialog'
import { useFailureText } from '@/hooks/use-failure-text'
import { deleteSignIn, savedSignInsQuery, saveSignIn } from '@/shared/ui/connection-access/saved-sign-ins-query'
import { newSignInDraft, readSignInDraft, signInDraftOf } from '@/shared/ui/connection-access/sign-in-draft'
import { SignInFields } from '@/shared/ui/connection-access/sign-in-fields'
import { SettingsBlock, SettingsItem, SettingsSection } from '@/shared/ui/settings/settings-layout'
import type { SavedSignIn } from '@rebroid/core/contracts/saved-sign-ins'

const SignInForm = ({ saved, onSaved }: { saved?: SavedSignIn; onSaved: () => void }) => {
  const t = useTranslations('signIns.manage')
  const failure = useFailureText()
  const [draft, setDraft] = useState(() => (saved ? signInDraftOf(saved) : newSignInDraft))
  const [submitted, setSubmitted] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string>()
  const { input, invalid } = readSignInDraft(draft, { saved })

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (pending) return
    setSubmitted(true)
    setError(undefined)
    if (invalid.length > 0) return
    setPending(true)
    try {
      await saveSignIn(input, saved?.id)
      onSaved()
    } catch (caught) {
      setError(failure.message(caught))
    } finally {
      setPending(false)
    }
  }
  return (
    <form
      noValidate
      autoComplete='off'
      className='grid gap-4'
      onSubmit={event => void submit(event)}
    >
      <DialogHeader>
        <ResponsiveDialogTitle>{saved ? t('editTitle', { name: saved.name }) : t('addTitle')}</ResponsiveDialogTitle>
        <ResponsiveDialogDescription>{t(saved ? 'editDescription' : 'addDescription')}</ResponsiveDialogDescription>
      </DialogHeader>
      <SignInFields
        draft={draft}
        onChange={part => setDraft(current => ({ ...current, ...part }))}
        invalid={submitted ? invalid : []}
        saved={saved}
        disabled={pending}
      />
      {error ? (
        <Notice
          tone='danger'
          title={t('failed')}
          description={error}
        />
      ) : null}
      <DialogActions
        submitLabel={t('save')}
        pending={pending}
        pendingLabel={t('saving')}
      />
    </form>
  )
}

/** The sign-ins that the account saved for its remote desktops and for the connections of virtual machines. */
export const SavedSignInsSection = () => {
  const t = useTranslations('signIns.manage')
  const failure = useFailureText()
  const queryClient = useQueryClient()
  const { data, error, isFetching, refetch } = useQuery(savedSignInsQuery)
  const [editing, setEditing] = useState<{ signIn?: SavedSignIn; open: boolean } | null>(null)
  const [deleting, setDeleting] = useState<SavedSignIn | null>(null)
  const [deletePending, setDeletePending] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const close = () => setEditing(current => current && { ...current, open: false })
  const reload = () => queryClient.invalidateQueries({ queryKey: savedSignInsQuery.queryKey })

  const remove = async () => {
    if (!deleting || deletePending) return
    setDeletePending(true)
    setDeleteError('')
    try {
      await deleteSignIn(deleting.id)
      setDeleting(null)
      await reload()
    } catch (caught) {
      setDeleteError(failure.message(caught))
    } finally {
      setDeletePending(false)
    }
  }
  const secretText = (secret: string) => {
    if (secret === 'key') return t('withKey')
    return t(secret === 'password' ? 'withPassword' : 'withoutSecret')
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
          description={[[signIn.domain, signIn.username].filter(Boolean).join('\\'), secretText(signIn.secret)]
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
              setDeleteError('')
              setDeleting(signIn)
            }}
          >
            {t('delete')}
          </Button>
        </SettingsItem>
      ))}
      {editing ? (
        <ResponsiveDialog
          open={editing.open}
          onOpenChange={open => {
            if (!open) close()
          }}
          onOpenChangeComplete={open => {
            if (!open) setEditing(null)
          }}
        >
          <ResponsiveDialogContent dialogClassName='max-w-md'>
            <ResponsiveDialogBody>
              <SignInForm
                saved={editing.signIn}
                onSaved={() => {
                  close()
                  void reload()
                }}
              />
            </ResponsiveDialogBody>
          </ResponsiveDialogContent>
        </ResponsiveDialog>
      ) : null}
      <ConfirmMutationDialog
        open={deleting !== null}
        title={t('deleteTitle', { name: deleting?.name ?? '' })}
        description={t('deleteDescription')}
        confirmLabel={t('delete')}
        pendingLabel={t('deleting')}
        pending={deletePending}
        error={deleteError}
        onConfirm={() => void remove()}
        onOpenChange={open => {
          if (!open && !deletePending) setDeleting(null)
        }}
      />
    </SettingsSection>
  )
}
