'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useParams, useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { countFieldChanges } from '@/components/ui/field-changes'
import { FormLoadingBoundary } from '@/components/ui/form-loading-boundary'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { panelSurfaceClassName } from '@/components/ui/surface'
import { useAction } from '@/hooks/use-action'
import { useSaveFeedback } from '@/hooks/use-save-feedback'
import { toast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'
import { saveVirtualMachineTemplateAction } from '@/server/orchestrator/virtual-machines/actions/provisioning-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { pagePath } from '@/shared/navigation/path'
import { CreateSummary, createPageClassName, createPageGridClassName } from '@/shared/ui/create-summary'
import { HostName } from '@/shared/ui/host-name'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageTitleSkeleton } from '@/shared/ui/page/page-title-skeleton'
import { UnsavedChanges } from '@/shared/ui/settings/unsaved-changes'
import { BreadcrumbSkeleton } from '../loading/vm-skeletons'
import { formGridClassName } from './form-grid'
import { MachineSummary, useMachineSummaryText } from './machine-summary'
import { draftOf, draftProblems, initialDraft, recipeOf, type RecipeDraft } from './recipe-draft'
import { RecipeForm } from './recipe-form'
import { emptyTemplateDetails, TemplateDetailsFields, type TemplateDetails } from './template-details-fields'
import { useMachineHost, type NewMachineHosts } from './use-machine-host'
import { machineTemplatesQueryKey } from './use-machine-templates'
import { useRecipeDraft } from './use-recipe-draft'
import type { VirtualMachineTemplate, VirtualMachineTemplateList } from '@/shared/contracts/virtual-machines'

/** A size is one choice, though it sets both the processors and the memory. */
const templateParts = ({ size, vcpus, memoryMib, ...rest }: RecipeDraft) => ({
  ...rest,
  hardware: [size, vcpus, memoryMib]
})

const Editor = ({ template, hosts: source }: { template: VirtualMachineTemplate | null; hosts?: NewMachineHosts }) => {
  const t = useTranslations('virtualMachines')
  const router = useRouter()
  const queryClient = useQueryClient()
  const { hosts, hostId, setHostId, options, trouble } = useMachineHost(source, template?.hostId)
  const {
    draft,
    blank,
    setDraft,
    startOver: startRecipeOver,
    keepSaved
  } = useRecipeDraft(hostId, options, offered =>
    template?.recipe && template.hostId === hostId ? draftOf(template.recipe, offered) : initialDraft(offered)
  )
  const [saved, setSaved] = useState(() => ({
    hostId: template?.hostId ?? null,
    details: template
      ? {
          name: template.name,
          description: template.description,
          maxPerUser: template.maxPerUser,
          enabled: template.enabled
        }
      : emptyTemplateDetails()
  }))
  const [details, setDetails] = useState<TemplateDetails>(saved.details)
  const [submitted, setSubmitted] = useState(false)
  const { run, pending, failure, clearFailure } = useAction()
  const failureNotice = useRef<HTMLDivElement>(null)
  // The save bar may be far from the notice.
  useEffect(() => {
    if (failure) failureNotice.current?.focus()
  }, [failure])
  const problems = draft && options ? draftProblems(draft, options, true) : {}
  const blocked = !draft || Object.keys(problems).length > 0
  const summaryText = useMachineSummaryText()
  const changeCount =
    countFieldChanges(details, saved.details) +
    (draft && blank ? countFieldChanges(templateParts(draft), templateParts(blank)) : 0) +
    (hostId === saved.hostId ? 0 : 1)
  const feedback = useSaveFeedback(JSON.stringify([draft, details]))
  const discard = () => {
    startRecipeOver()
    setDetails(saved.details)
    setSubmitted(false)
    clearFailure()
    if (saved.hostId && hostId !== saved.hostId) setHostId(saved.hostId)
  }

  const save = async () => {
    setSubmitted(true)
    if (!draft || !hostId || blocked || !details.name.trim()) return
    await run(async () => {
      const { name } = unwrapActionResult(
        await saveVirtualMachineTemplateAction(template?.id ?? null, {
          name: details.name.trim(),
          description: details.description.trim(),
          hostId,
          recipe: recipeOf(draft, { forTemplate: true }),
          maxPerUser: details.maxPerUser,
          enabled: details.enabled
        })
      )
      await queryClient.invalidateQueries({ queryKey: machineTemplatesQueryKey })
      if (template) {
        const named = { ...details, name: details.name.trim(), description: details.description.trim() }
        setDetails(named)
        setSaved({ hostId, details: named })
        keepSaved(draft)
        feedback.confirmSaved(JSON.stringify([draft, named]))
        router.refresh()
        return
      }
      toast({ title: t('templates.form.saved', { name }), variant: 'success' })
      router.push(pagePath('/admin/virtual-machines/templates'))
    })
  }

  const status = () => {
    if (!details.name.trim()) return t('templates.form.nameMissing')
    if (!draft) return t(trouble ? 'provisioning.loadFailed' : 'provisioning.summary.loading')
    return blocked ? t('provisioning.summary.fixFields') : summaryText(draft)
  }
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
          trouble={trouble}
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
                    title={failure.message}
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
              {hosts.length > 1 && hostId ? (
                <Section
                  surface='panel'
                  title={t('provisioning.host')}
                  description={t('provisioning.hostDescription')}
                >
                  <div className={formGridClassName}>
                    <Select
                      value={hostId}
                      onValueChange={value => setHostId(String(value))}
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
                            <HostName
                              hostId={host.id}
                              name={host.name}
                            />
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
            status={status()}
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
        <UnsavedChanges
          changeCount={changeCount}
          saving={pending}
          saved={feedback.saved}
          saveDisabled={blocked || !details.name.trim()}
          onSave={() => void save()}
          onDiscard={discard}
        />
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
  hosts: NewMachineHosts
}) => (
  <StandardPage>
    <PageHeader
      page={template ? '/admin/virtual-machines/templates/[id]' : '/admin/virtual-machines/templates/new'}
      title={template?.name}
    />
    <PageContent>
      <Editor
        template={template}
        hosts={hosts}
      />
    </PageContent>
  </StandardPage>
)

const LoadingPage = ({ template, header }: { template: VirtualMachineTemplate | null; header: ReactNode }) => (
  <StandardPage>
    {header}
    <PageContent>
      <FormLoadingBoundary>
        <Editor template={template} />
      </FormLoadingBoundary>
    </PageContent>
  </StandardPage>
)

export const NewTemplateLoading = () => (
  <LoadingPage
    template={null}
    header={<PageHeader page='/admin/virtual-machines/templates/new' />}
  />
)

/** The editor of a template before its read, with the template where the list has it. */
export const TemplateEditorLoading = () => {
  const { id } = useParams<{ id?: string }>()
  const queryClient = useQueryClient()
  const [known] = useState(
    () =>
      queryClient
        .getQueryData<VirtualMachineTemplateList>(machineTemplatesQueryKey)
        ?.templates.find(template => template.id === id) ?? null
  )
  return (
    <LoadingPage
      template={known}
      header={
        <PageHeader
          page='/admin/virtual-machines/templates/[id]'
          title={known?.name ?? <PageTitleSkeleton />}
          resource={known ? undefined : <BreadcrumbSkeleton />}
        />
      }
    />
  )
}
