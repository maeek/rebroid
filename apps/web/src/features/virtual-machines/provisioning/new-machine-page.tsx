'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { IconCode, IconTemplate } from '@tabler/icons-react'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { panelSurfaceClassName } from '@/components/ui/surface'
import { Switch } from '@/components/ui/switch'
import { useFailureText } from '@/hooks/use-failure-text'
import { cn } from '@/lib/utils'
import { createVirtualMachineAction } from '@/server/orchestrator/virtual-machines/actions/provisioning-actions'
import { ActionResultError, type ActionError } from '@/shared/actions/action-result'
import { virtualMachineViewHref } from '@/shared/model/machines/virtual-machine-links'
import { machineNameFrom, virtualMachineNamePattern } from '@/shared/model/virtual-machines/new-machine'
import { virtualMachineListQueryKey } from '@/shared/model/virtual-machines/query-keys'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { formGridClassName } from './form-grid'
import { MachineSummary } from './machine-summary'
import { MachineXmlDialog } from './machine-xml-dialog'
import { draftProblems, initialDraft, recipeOf, type RecipeDraft } from './recipe-draft'
import { RecipeForm } from './recipe-form'
import { SaveTemplateDialog } from './save-template-dialog'
import { useCreationOptions } from './use-creation-options'
import { useMachineCreatedToast } from './use-machine-created-toast'
import type { VirtualMachineCreationOptions } from '@/shared/contracts/virtual-machines'

export type NewMachineHost = { id: string; name: string; connected: boolean }

const HostSelect = ({
  hosts,
  hostId,
  onHostChange
}: {
  hosts: readonly NewMachineHost[]
  hostId: string
  onHostChange: (hostId: string) => void
}) => {
  const t = useTranslations('virtualMachines.provisioning')
  return (
    <FormField
      layout='vertical'
      label={t('host')}
      description={t('hostDescription')}
    >
      <Select
        value={hostId}
        onValueChange={value => onHostChange(String(value))}
      >
        <SelectTrigger
          aria-label={t('host')}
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
    </FormField>
  )
}

/** The name people see, the name libvirt keeps (filled from the first until edited) and, with several hosts, where. */
const NameSection = ({
  displayName,
  hostName,
  onDisplayNameChange,
  onHostNameChange,
  hostNameInvalid,
  hostSelect
}: {
  displayName: string
  hostName: string
  onDisplayNameChange: (value: string) => void
  onHostNameChange: (value: string) => void
  hostNameInvalid: boolean
  hostSelect: ReactNode
}) => {
  const t = useTranslations('virtualMachines.provisioning.name')
  return (
    <Section
      surface='panel'
      title={t('title')}
    >
      <div className={formGridClassName}>
        <FormField
          layout='vertical'
          label={t('label')}
        >
          <Input
            value={displayName}
            maxLength={64}
            placeholder={t('placeholder')}
            onChange={event => onDisplayNameChange(event.target.value)}
          />
        </FormField>
        <FormField
          layout='vertical'
          label={t('hostName')}
          error={hostNameInvalid ? t('hostNameInvalid') : undefined}
        >
          <Input
            value={hostName}
            maxLength={64}
            className='font-mono'
            aria-invalid={hostNameInvalid || undefined}
            onChange={event => onHostNameChange(event.target.value)}
          />
        </FormField>
        {hostSelect}
      </div>
    </Section>
  )
}

const LoadingForm = () => (
  <div className='grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]'>
    <div className='grid gap-5'>
      {[28, 40, 36, 24].map(height => (
        <Skeleton
          key={height}
          className='rounded-feature'
          style={{ height: `${height / 4}rem` }}
        />
      ))}
    </div>
    <Skeleton className='h-80 rounded-feature' />
  </div>
)

const CreateForm = ({
  options,
  hosts,
  hostId,
  onHostChange
}: {
  options: VirtualMachineCreationOptions
  hosts: readonly NewMachineHost[]
  hostId: string
  onHostChange: (hostId: string) => void
}) => {
  const t = useTranslations('virtualMachines.provisioning')
  const router = useRouter()
  const queryClient = useQueryClient()
  const failureText = useFailureText()
  const [draft, setDraft] = useState<RecipeDraft>(() => initialDraft(options))
  const [displayName, setDisplayName] = useState('')
  const [hostNameOverride, setHostNameOverride] = useState<string | null>(null)
  const [start, setStart] = useState(true)
  const [xmlOpen, setXmlOpen] = useState(false)
  const [templateOpen, setTemplateOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<ActionError | null>(null)
  const reportCreated = useMachineCreatedToast()

  const hostName = hostNameOverride ?? (machineNameFrom(displayName) || machineNameFrom(t(`presets.${draft.osPreset}`)))
  const hostNameInvalid = !virtualMachineNamePattern.test(hostName)
  const problems = draftProblems(draft, options, false)
  const blocked = hostNameInvalid || Object.keys(problems).length > 0 || options.pools.length === 0
  const recipe = useMemo(() => recipeOf(draft), [draft])

  const create = async (xml: string | null) => {
    if (blocked || pending) return
    setPending(true)
    setFailure(null)
    try {
      const result = await createVirtualMachineAction(hostId, {
        name: hostName,
        displayName: displayName.trim() || null,
        recipe,
        xml,
        start
      })
      if (!result.ok) {
        setFailure(result.error)
        return
      }
      const { machine } = result.data
      await queryClient.invalidateQueries({ queryKey: virtualMachineListQueryKey })
      reportCreated(result.data, start)
      setXmlOpen(false)
      router.push(virtualMachineViewHref(machine.hostId, machine.uuid))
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
        onChange={setDraft}
        leading={
          <NameSection
            displayName={displayName}
            hostName={hostName}
            hostNameInvalid={hostNameInvalid}
            onDisplayNameChange={setDisplayName}
            onHostNameChange={setHostNameOverride}
            hostSelect={
              hosts.length > 1 ? (
                <HostSelect
                  hosts={hosts}
                  hostId={hostId}
                  onHostChange={onHostChange}
                />
              ) : null
            }
          />
        }
      />
      <aside
        aria-label={t('summary.title')}
        className={cn(panelSurfaceClassName, 'grid gap-4 rounded-feature p-5 lg:sticky lg:top-4')}
      >
        <MachineSummary
          name={displayName.trim() || hostName}
          draft={draft}
          options={options}
        >
          {options.pools.length === 0 ? (
            <Notice
              tone='warning'
              title={t('noPools')}
            />
          ) : null}
          {failure ? (
            <Notice
              tone='danger'
              title={failureText.message(new ActionResultError(failure))}
              requestId={failure.requestId}
            />
          ) : null}
          <label className='flex items-center justify-between gap-3 border-t border-surface-border/60 pt-4 text-sm'>
            {t('summary.start')}
            <Switch
              checked={start}
              onCheckedChange={setStart}
            />
          </label>
          <MutationButton
            pending={pending}
            pendingLabel={t('summary.creating')}
            disabled={blocked}
            onClick={() => void create(null)}
          >
            {t('summary.create')}
          </MutationButton>
          <div className='grid grid-cols-2 gap-2'>
            <Button
              type='button'
              variant='secondary'
              disabled={blocked}
              onClick={() => setXmlOpen(true)}
            >
              <IconCode aria-hidden />
              {t('summary.reviewXml')}
            </Button>
            <Button
              type='button'
              variant='secondary'
              disabled={Object.keys(draftProblems(draft, options, true)).length > 0}
              onClick={() => setTemplateOpen(true)}
            >
              <IconTemplate aria-hidden />
              {t('summary.saveTemplate')}
            </Button>
          </div>
        </MachineSummary>
      </aside>
      <MachineXmlDialog
        open={xmlOpen}
        onOpenChange={setXmlOpen}
        hostId={hostId}
        name={hostName}
        recipe={recipe}
        pending={pending}
        failure={failure}
        onCreate={xml => void create(xml)}
      />
      <SaveTemplateDialog
        open={templateOpen}
        onOpenChange={setTemplateOpen}
        hostId={hostId}
        recipe={recipeOf(draft, { forTemplate: true })}
        suggestedName={displayName.trim()}
      />
    </div>
  )
}

export const NewMachineHeader = () => {
  const t = useTranslations('virtualMachines.provisioning')
  const tNew = useTranslations('virtualMachines.newMachine')
  return (
    <PageHeader
      section={{ label: t('machines'), href: '/machines' }}
      trail={[{ label: t('title'), href: '/machines/new/vm' }]}
      breadcrumbLabel={tNew('scratch')}
      title={t('title')}
      description={t('description')}
    />
  )
}

/** Creating a virtual machine from scratch: plain choices first, every libvirt detail one click away. */
export const NewMachinePage = ({ hosts }: { hosts: readonly NewMachineHost[] }) => {
  const t = useTranslations('virtualMachines.provisioning')
  const failureText = useFailureText()
  const [hostId, setHostId] = useState<string | null>(
    () => hosts.find(host => host.connected)?.id ?? hosts[0]?.id ?? null
  )
  const query = useCreationOptions(hostId)
  return (
    <StandardPage>
      <NewMachineHeader />
      <PageContent>
        {query.isPending && hostId ? <LoadingForm /> : null}
        {query.isError ? (
          <Notice
            tone='warning'
            title={t('loadFailed')}
            description={failureText.message(query.error)}
            retry={{ onRetry: () => void query.refetch() }}
          />
        ) : null}
        {query.data && hostId ? (
          <CreateForm
            key={hostId}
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
