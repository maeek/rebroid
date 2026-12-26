'use client'

import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { countFieldChanges, FieldChangesProvider } from '@/components/ui/field-changes'
import { Notice } from '@/components/ui/notice'
import { useFailureText } from '@/hooks/use-failure-text'
import { useSaveFeedback } from '@/hooks/use-save-feedback'
import { toast } from '@/hooks/use-toast'
import { saveWorkspaceTemplateAction } from '@/server/orchestrator/container-workspaces/template-actions'
import { ActionResultError, type ActionError } from '@/shared/actions/action-result'
import { workspaceTemplatesQueryKey } from '@/shared/model/machines/container-workspace'
import { pagePath } from '@/shared/navigation/path'
import { CreateSummary, createPageClassName, createPageGridClassName } from '@/shared/ui/create-summary'
import { SettingsSections } from '@/shared/ui/settings/settings-layout'
import { UnsavedChangesBar } from '@/shared/ui/settings/unsaved-changes-bar'
import { UnsavedChangesGuard } from '@/shared/ui/unsaved-changes-dialog'
import { BasicSections } from './basic-sections'
import { useDraftErrors, type FieldErrors, type TemplateOptions } from './editor-form'
import { NetworkSections } from './network-sections'
import { OptionalSections } from './optional-sections'
import { draftOf, draftProblems, newDraft, refusedFields, requestOf, type TemplateDraft } from './template-draft'
import { TemplateSummary } from './template-summary'
import { useDraftSummary } from './use-draft-summary'
import type { WorkspaceTemplate } from '@/shared/contracts/container-workspaces'

/** Moves focus to what the last attempt to save marked, which may be far from the button. */
const useFocusOnProblem = () => {
  const root = useRef<HTMLDivElement>(null)
  const [attempts, setAttempts] = useState(0)
  useEffect(() => {
    if (attempts === 0) return
    root.current?.querySelector<HTMLElement>('[data-save-failure], [aria-invalid="true"]')?.focus()
  }, [attempts])
  return { root, focusProblem: () => setAttempts(count => count + 1) }
}

type Subject = { template: WorkspaceTemplate } | { template: null; image: TemplateDraft['image'] }

/** The settings of a workspace. A new one starts from its image; a saved one shows what it has. */
export const TemplateEditor = ({ options, ...subject }: { options: TemplateOptions } & Subject) => {
  const t = useTranslations('workspaceTemplates.editor')
  const router = useRouter()
  const queryClient = useQueryClient()
  const failureText = useFailureText()
  const { catalog, groups } = options
  const existing = subject.template !== null
  const [saved, setSaved] = useState(() => ({
    draft: subject.template ? draftOf(subject.template, catalog, groups) : newDraft(catalog, subject.image),
    unreadable: subject.template?.management?.settings === null
  }))
  const [draft, setDraft] = useState<TemplateDraft>(saved.draft)
  const [submitted, setSubmitted] = useState(false)
  const [pending, setPending] = useState(false)
  const [refused, setRefused] = useState<FieldErrors>({})
  const [failure, setFailure] = useState<ActionError | null>(null)
  const { root, focusProblem } = useFocusOnProblem()
  const feedback = useSaveFeedback(JSON.stringify(draft))

  const problems = draftProblems(draft, catalog)
  const blocked = Object.keys(problems).length > 0
  const errors = { ...refused, ...useDraftErrors(draft, problems, catalog, { submitted, existing }) }
  const summary = useDraftSummary(draft, options)
  const changeCount = countFieldChanges(draft, saved.draft)

  const update = (patch: Partial<TemplateDraft>) => {
    setDraft(current => ({ ...current, ...patch }))
    // What the server said is about the values it was sent.
    setRefused(current => Object.fromEntries(Object.entries(current).filter(([field]) => !Object.hasOwn(patch, field))))
    setFailure(null)
  }
  const discard = () => {
    setDraft(saved.draft)
    setSubmitted(false)
    setRefused({})
    setFailure(null)
  }

  const save = async () => {
    setSubmitted(true)
    if (pending) return
    if (blocked) {
      focusProblem()
      return
    }
    setPending(true)
    setFailure(null)
    setRefused({})
    try {
      const result = await saveWorkspaceTemplateAction(subject.template?.id ?? null, requestOf(draft, catalog))
      if (!result.ok) {
        const fields = refusedFields(result.error.fieldErrors)
        setRefused(fields)
        if (Object.keys(fields).length === 0) setFailure(result.error)
        focusProblem()
        return
      }
      await queryClient.invalidateQueries({ queryKey: workspaceTemplatesQueryKey })
      if (!existing) {
        toast({ title: t('created', { name: result.data.name }), variant: 'success' })
        router.push(pagePath('/admin/workspaces'))
        return
      }
      setSubmitted(false)
      const stored = draftOf(result.data, catalog, groups)
      setSaved({ draft: stored, unreadable: result.data.management?.settings === null })
      // Keep what was typed while the save was on its way.
      setDraft(current => (current === draft ? stored : current))
      feedback.confirmSaved(JSON.stringify(stored))
      router.refresh()
    } finally {
      setPending(false)
    }
  }

  const form = { ...options, draft, errors, update }
  const sections = (
    <SettingsSections>
      {failure ? (
        <div
          data-save-failure
          tabIndex={-1}
        >
          <Notice
            tone='danger'
            title={failureText.message(new ActionResultError(failure))}
            requestId={failure.requestId}
          />
        </div>
      ) : null}
      {saved.unreadable ? (
        <Notice
          tone='warning'
          title={t('unreadable.title')}
          description={t('unreadable.description')}
          actions={
            // Nothing has changed yet, so the bar under the page offers no save.
            <Button
              type='button'
              variant='secondary'
              size='sm'
              disabled={pending}
              onClick={() => void save()}
            >
              {t('unreadable.save')}
            </Button>
          }
        />
      ) : null}
      <BasicSections form={form} />
      <NetworkSections form={form} />
      <OptionalSections
        form={form}
        summary={summary}
      />
    </SettingsSections>
  )

  if (existing)
    return (
      <div
        ref={root}
        className={createPageClassName}
      >
        <FieldChangesProvider
          value={draft}
          baseline={saved.draft}
        >
          {sections}
        </FieldChangesProvider>
        <UnsavedChangesBar
          changeCount={changeCount}
          saving={pending}
          saved={feedback.saved}
          onSave={() => void save()}
          onDiscard={discard}
        />
        <UnsavedChangesGuard
          dirty={changeCount > 0}
          onDiscard={discard}
        />
      </div>
    )

  const marked = Object.keys(errors).length > 0
  return (
    <div
      ref={root}
      className={createPageClassName}
    >
      <div className={createPageGridClassName}>
        {sections}
        <CreateSummary
          label={t('summary.title')}
          detailsTitle={t('summary.title')}
          details={() => (
            <TemplateSummary
              draft={draft}
              catalog={catalog}
              summary={summary}
            />
          )}
          status={marked ? t('summary.correct') : summary.size}
          tone={marked ? 'warning' : 'success'}
          action={{
            label: t('create'),
            shortLabel: t('create'),
            pending,
            pendingLabel: t('creating'),
            // Stays pressable, so that a press marks what is missing.
            disabled: false,
            onClick: () => void save()
          }}
        />
      </div>
    </div>
  )
}
