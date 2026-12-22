'use client'

import { useState, type ComponentProps, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { panelSurfaceClassName } from '@/components/ui/surface'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'
import { saveVirtualMachineTemplateAction } from '@/server/orchestrator/virtual-machines/actions/provisioning-actions'
import { ActionResultError, type ActionError } from '@/shared/actions/action-result'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageTitleSkeleton } from '@/shared/ui/page/page-title-skeleton'
import { BreadcrumbSkeleton } from '../loading/vm-skeletons'
import { formGridClassName } from './form-grid'
import { MachineSummary } from './machine-summary'
import { NewMachineHeader, type NewMachineHost } from './new-machine-page'
import { draftOf, draftProblems, initialDraft, recipeOf, type RecipeDraft } from './recipe-draft'
import { RecipeForm } from './recipe-form'
import { emptyTemplateDetails, TemplateDetailsFields, type TemplateDetails } from './template-details-fields'
import { useCreationOptions } from './use-creation-options'
import { machineTemplatesQueryKey } from './use-machine-templates'
import type { VirtualMachineCreationOptions, VirtualMachineTemplate } from '@/shared/contracts/virtual-machines'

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
  const [draft, setDraft] = useState<RecipeDraft>(() =>
    template?.recipe && template.hostId === hostId ? draftOf(template.recipe, options) : initialDraft(options)
  )
  const [details, setDetails] = useState<TemplateDetails>(() =>
    template
      ? {
          name: template.name,
          description: template.description,
          maxPerUser: template.maxPerUser,
          enabled: template.enabled
        }
      : emptyTemplateDetails()
  )
  const [submitted, setSubmitted] = useState(false)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<ActionError | null>(null)
  const problems = draftProblems(draft, options, true)
  const blocked = Object.keys(problems).length > 0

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
      toast({ title: t('templates.form.saved', { name: result.data.name }), variant: 'success' })
      router.push('/virtual-machines/templates')
    } finally {
      setPending(false)
    }
  }

  return (
    <div className='grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]'>
      <RecipeForm
        draft={draft}
        options={options}
        problems={problems}
        forTemplate
        onChange={setDraft}
        leading={
          <>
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
      <aside
        aria-label={t('provisioning.summary.title')}
        className={cn(panelSurfaceClassName, 'grid gap-4 rounded-feature p-5 lg:sticky lg:top-4')}
      >
        <MachineSummary
          name={details.name.trim()}
          draft={draft}
          options={options}
        >
          {failure ? (
            <Notice
              tone='danger'
              title={failureText.message(new ActionResultError(failure))}
              requestId={failure.requestId}
            />
          ) : null}
          <MutationButton
            pending={pending}
            pendingLabel={t('templates.form.saving')}
            disabled={blocked}
            onClick={() => void save()}
          >
            {t('templates.form.save')}
          </MutationButton>
        </MachineSummary>
      </aside>
    </div>
  )
}

const TemplateHeader = (props: Pick<ComponentProps<typeof PageHeader>, 'title' | 'breadcrumbLabel'>) => {
  const t = useTranslations('virtualMachines.templates')
  const navigation = useTranslations('shell.navigation')
  return (
    <PageHeader
      section={{ label: navigation('groups.virtualMachines') }}
      trail={[{ label: t('title'), href: '/virtual-machines/templates' }]}
      {...props}
    />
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
      <TemplateHeader title={template ? template.name : t('templates.new')} />
      <PageContent>
        {query.isPending && hostId ? <Skeleton className='h-96 rounded-feature' /> : null}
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
        className='grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]'
      >
        <div className='grid gap-5'>
          <Skeleton className='h-40 rounded-feature' />
          <Skeleton className='h-64 rounded-feature' />
        </div>
        <Skeleton className='h-72 rounded-feature' />
      </div>
    </PageContent>
  </StandardPage>
)

export const NewTemplateLoading = () => {
  const t = useTranslations('virtualMachines.templates')
  return (
    <ProvisioningLoading>
      <TemplateHeader title={t('new')} />
    </ProvisioningLoading>
  )
}

export const TemplateEditorLoading = () => (
  <ProvisioningLoading>
    <TemplateHeader
      title={<PageTitleSkeleton />}
      breadcrumbLabel={<BreadcrumbSkeleton />}
    />
  </ProvisioningLoading>
)

export const NewMachineLoading = () => (
  <ProvisioningLoading>
    <NewMachineHeader />
  </ProvisioningLoading>
)
