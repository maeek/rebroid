'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { countFieldChanges } from '@/components/ui/field-changes'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { panelSurfaceClassName } from '@/components/ui/surface'
import { useFailureText } from '@/hooks/use-failure-text'
import { useSaveFeedback } from '@/hooks/use-save-feedback'
import { toast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'
import { saveVirtualMachineTemplateAction } from '@/server/orchestrator/virtual-machines/actions/provisioning-actions'
import { ActionResultError, type ActionError } from '@/shared/actions/action-result'
import { pagePath } from '@/shared/navigation/path'
import { CreateSummary, createPageClassName, createPageGridClassName } from '@/shared/ui/create-summary'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageTitleSkeleton } from '@/shared/ui/page/page-title-skeleton'
import { UnsavedChangesBar } from '@/shared/ui/settings/unsaved-changes-bar'
import { UnsavedChangesGuard } from '@/shared/ui/unsaved-changes-dialog'
import { BreadcrumbSkeleton } from '../loading/vm-skeletons'
import { formGridClassName } from './form-grid'
import { MachineSummary, useMachineSummaryText } from './machine-summary'
import { NewMachineHeader, type NewMachineHost } from './new-machine-page'
import { draftOf, draftProblems, initialDraft, recipeOf, type RecipeDraft } from './recipe-draft'
import { RecipeForm } from './recipe-form'
import { emptyTemplateDetails, TemplateDetailsFields, type TemplateDetails } from './template-details-fields'
import { useCreationOptions } from './use-creation-options'
import { machineTemplatesQueryKey } from './use-machine-templates'
import type { VirtualMachineCreationOptions, VirtualMachineTemplate } from '@/shared/contracts/virtual-machines'

/** A size is one choice, though it sets both the processors and the memory. */
const templateParts = ({ size, vcpus, memoryMib, ...rest }: RecipeDraft) => ({
  ...rest,
  hardware: [size, vcpus, memoryMib]
})

const Editor = ({
  template,
  options,
  hosts,
  hostId,
  onHostChange
}: {
  template: VirtualMachineTemplate | null
  options: VirtualMachineCreationOptions
  hosts: readonly NewMachineHost[]
  hostId: string
  onHostChange: (hostId: string) => void
}) => {
  const t = useTranslations('virtualMachines')
  const router = useRouter()
  const queryClient = useQueryClient()
  const failureText = useFailureText()
  const [saved, setSaved] = useState(() => ({
    hostId: template?.hostId ?? hostId,
    draft: template?.recipe && template.hostId === hostId ? draftOf(template.recipe, options) : initialDraft(options),
    details: template
      ? {
          name: template.name,
          description: template.description,
          maxPerUser: template.maxPerUser,
          enabled: template.enabled
        }
      : emptyTemplateDetails()
  }))
  const [draft, setDraft] = useState<RecipeDraft>(saved.draft)
  const [details, setDetails] = useState<TemplateDetails>(saved.details)
  const [submitted, setSubmitted] = useState(false)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<ActionError | null>(null)
  const failureNotice = useRef<HTMLDivElement>(null)
  // The save bar may be far from the notice.
  useEffect(() => {
    if (failure) failureNotice.current?.focus()
  }, [failure])
  const problems = draftProblems(draft, options, true)
  const blocked = Object.keys(problems).length > 0
  const summary = useMachineSummaryText(draft)
  const changeCount =
    countFieldChanges(details, saved.details) +
    countFieldChanges(templateParts(draft), templateParts(saved.draft)) +
    (hostId === saved.hostId ? 0 : 1)
  const feedback = useSaveFeedback(JSON.stringify([draft, details]))
  const discard = () => {
    setDraft(saved.draft)
    setDetails(saved.details)
    setSubmitted(false)
    setFailure(null)
    if (hostId !== saved.hostId) onHostChange(saved.hostId)
  }

  const save = async () => {
    setSubmitted(true)
    if (pending || blocked || !details.name.trim()) return
    setPending(true)
    setFailure(null)
    try {
      const result = await saveVirtualMachineTemplateAction(template?.id ?? null, {
        name: details.name.trim(),
        description: details.description.trim(),
        hostId,
        recipe: recipeOf(draft, { forTemplate: true }),
        maxPerUser: details.maxPerUser,
        enabled: details.enabled
      })
      if (!result.ok) {
        setFailure(result.error)
        return
      }
      await queryClient.invalidateQueries({ queryKey: machineTemplatesQueryKey })
      if (template) {
        const named = { ...details, name: details.name.trim(), description: details.description.trim() }
        setDetails(named)
        setSaved({ hostId, draft, details: named })
        feedback.confirmSaved(JSON.stringify([draft, named]))
        router.refresh()
        return
      }
      toast({ title: t('templates.form.saved', { name: result.data.name }), variant: 'success' })
      router.push(pagePath('/admin/virtual-machines/templates'))
    } finally {
      setPending(false)
    }
  }

  let status = summary
  if (blocked) status = t('provisioning.summary.fixFields')
  if (!details.name.trim()) status = t('templates.form.nameMissing')
  const machineSummary = (
    <MachineSummary
      name={details.name.trim()}
      color={null}
      draft={draft}
      options={options}
    />
  )

  return (
    <div className={createPageClassName}>
      <div className={createPageGridClassName}>
        <RecipeForm
          draft={draft}
          options={options}
          problems={problems}
          forTemplate
          onChange={setDraft}
          leading={
            <>
              {failure ? (
                <div
                  ref={failureNotice}
                  tabIndex={-1}
                >
                  <Notice
                    tone='danger'
                    title={failureText.message(new ActionResultError(failure))}
                    requestId={failure.requestId}
                  />
                </div>
              ) : null}
              <Section
                surface='panel'
                title={t('templates.form.details')}
              >
                <TemplateDetailsFields
                  details={details}
                  showErrors={submitted}
                  onChange={setDetails}
                />
              </Section>
              {hosts.length > 1 ? (
                <Section
                  surface='panel'
                  title={t('provisioning.host')}
                  description={t('provisioning.hostDescription')}
                >
                  <div className={formGridClassName}>
                    <Select
                      value={hostId}
                      onValueChange={value => onHostChange(String(value))}
                    >
                      <SelectTrigger
                        aria-label={t('provisioning.host')}
                        className='w-full'
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {hosts.map(host => (
                          <SelectItem
                            key={host.id}
                            value={host.id}
                            disabled={!host.connected}
                          >
                            {host.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </Section>
              ) : null}
            </>
          }
        />
        {template ? (
          <aside
            aria-label={t('provisioning.summary.title')}
            className={cn(
              panelSurfaceClassName,
              'sticky top-[calc(var(--console-top-inset)+1rem)] hidden p-5 lg:@min-[60rem]/create:grid'
            )}
          >
            {machineSummary}
          </aside>
        ) : (
          <CreateSummary
            label={t('provisioning.summary.title')}
            detailsTitle={t('templates.form.details')}
            details={() => machineSummary}
            status={status}
            tone={blocked || !details.name.trim() ? 'warning' : 'success'}
            action={{
              label: t('templates.form.save'),
              shortLabel: t('templates.form.save'),
              pending,
              pendingLabel: t('templates.form.saving'),
              disabled: blocked,
              onClick: () => void save()
            }}
          />
        )}
      </div>
      {template ? (
        <>
          <UnsavedChangesBar
            changeCount={changeCount}
            saving={pending}
            saved={feedback.saved}
            saveDisabled={blocked || !details.name.trim()}
            onSave={() => void save()}
            onDiscard={discard}
          />
          <UnsavedChangesGuard
            dirty={changeCount > 0}
            onDiscard={discard}
          />
        </>
      ) : null}
    </div>
  )
}

/** A template's details and hardware, made or changed by an administrator. */
export const TemplateEditorPage = ({
  template,
  hosts
}: {
  template: VirtualMachineTemplate | null
  hosts: readonly NewMachineHost[]
}) => {
  const t = useTranslations('virtualMachines')
  const failureText = useFailureText()
  const [hostId, setHostId] = useState<string | null>(
    () => template?.hostId ?? hosts.find(host => host.connected)?.id ?? hosts[0]?.id ?? null
  )
  const query = useCreationOptions(hostId)
  return (
    <StandardPage>
      <PageHeader
        page={template ? '/admin/virtual-machines/templates/[id]' : '/admin/virtual-machines/templates/new'}
        title={template?.name}
      />
      <PageContent>
        {query.isPending && hostId ? <Skeleton className='h-96 rounded-panel' /> : null}
        {query.isError ? (
          <Notice
            tone='warning'
            title={t('provisioning.loadFailed')}
            description={failureText.message(query.error)}
            retry={{ onRetry: () => void query.refetch() }}
          />
        ) : null}
        {query.data && hostId ? (
          <Editor
            key={hostId}
            template={template}
            options={query.data}
            hosts={hosts}
            hostId={hostId}
            onHostChange={setHostId}
          />
        ) : null}
      </PageContent>
    </StandardPage>
  )
}

/** The body of the editor and the new machine page while their first read is on its way. */
const ProvisioningLoading = ({ children }: { children: ReactNode }) => (
  <StandardPage>
    {children}
    <PageContent>
      <div
        aria-hidden
        className={createPageClassName}
      >
        <div className={createPageGridClassName}>
          <div className='grid gap-5'>
            <Skeleton className='h-40 rounded-panel' />
            <Skeleton className='h-64 rounded-panel' />
          </div>
          <Skeleton className='h-72 rounded-panel max-lg:hidden @max-[60rem]/create:hidden' />
        </div>
      </div>
    </PageContent>
  </StandardPage>
)

export const NewTemplateLoading = () => (
  <ProvisioningLoading>
    <PageHeader page='/admin/virtual-machines/templates/new' />
  </ProvisioningLoading>
)

export const TemplateEditorLoading = () => (
  <ProvisioningLoading>
    <PageHeader
      page='/admin/virtual-machines/templates/[id]'
      title={<PageTitleSkeleton />}
      resource={<BreadcrumbSkeleton />}
    />
  </ProvisioningLoading>
)

export const NewMachineLoading = () => (
  <ProvisioningLoading>
    <NewMachineHeader />
  </ProvisioningLoading>
)
