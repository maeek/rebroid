'use client'

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { libvirtNamePattern, machineMetadataLimits } from '@rebroid/core/virtual-machines/limits'
import { IconCode, IconTemplate } from '@tabler/icons-react'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { fieldValuesEqual } from '@/components/ui/field-changes'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { useFailureText } from '@/hooks/use-failure-text'
import { createVirtualMachineAction } from '@/server/orchestrator/virtual-machines/actions/provisioning-actions'
import { ActionResultError, type ActionError } from '@/shared/actions/action-result'
import { virtualMachineViewHref } from '@/shared/model/machines/virtual-machine-links'
import { machineNameFrom } from '@/shared/model/virtual-machines/new-machine'
import { virtualMachineListQueryKey } from '@/shared/model/virtual-machines/query-keys'
import { CreateSummary, createPageClassName, createPageGridClassName } from '@/shared/ui/create-summary'
import { MachineColorField } from '@/shared/ui/machine-icon/machine-color-picker'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { formGridClassName } from './form-grid'
import { MachineSummary, useMachineSummaryText } from './machine-summary'
import { MachineXmlDialog } from './machine-xml-dialog'
import { draftProblems, initialDraft, recipeOf, type RecipeDraft } from './recipe-draft'
import { RecipeForm } from './recipe-form'
import { SaveTemplateDialog } from './save-template-dialog'
import { useCreationOptions } from './use-creation-options'
import { useMachineCreatedToast } from './use-machine-created-toast'
import type { VirtualMachineCreationOptions } from '@/shared/contracts/virtual-machines'
import type { MachineColorKey } from '@rebroid/core/machines/colors'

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

/**
 * The name people see, the name libvirt keeps (filled from the first until edited), the icon's color and, with several
 * hosts, where.
 */
const NameSection = ({
  displayName,
  hostName,
  color,
  onColorChange,
  onDisplayNameChange,
  onHostNameChange,
  hostNameInvalid,
  hostSelect
}: {
  displayName: string
  hostName: string
  color: MachineColorKey | null
  onColorChange: (color: MachineColorKey | null) => void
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
            maxLength={machineMetadataLimits.maxDisplayNameLength}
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
        <div className='col-span-full'>
          <MachineColorField
            name={displayName.trim() || hostName}
            value={color}
            onChange={onColorChange}
          />
        </div>
      </div>
    </Section>
  )
}

const LoadingForm = () => (
  <div className={createPageClassName}>
    <div className={createPageGridClassName}>
      <div className='grid gap-5'>
        {[28, 40, 36, 24].map(height => (
          <Skeleton
            key={height}
            className='rounded-panel'
            style={{ height: `${height / 4}rem` }}
          />
        ))}
      </div>
      <Skeleton className='h-80 rounded-panel max-lg:hidden @max-[60rem]/create:hidden' />
    </div>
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
  const [blank] = useState(() => initialDraft(options))
  const [draft, setDraft] = useState<RecipeDraft>(blank)
  const [displayName, setDisplayName] = useState('')
  const [hostNameOverride, setHostNameOverride] = useState<string | null>(null)
  const [color, setColor] = useState<MachineColorKey | null>(null)
  const [start, setStart] = useState(true)
  const [xmlOpen, setXmlOpen] = useState(false)
  const [templateOpen, setTemplateOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<ActionError | null>(null)
  const reportCreated = useMachineCreatedToast()
  const summary = useMachineSummaryText(draft)
  const failureNotice = useRef<HTMLDivElement>(null)

  const hostName = hostNameOverride ?? (machineNameFrom(displayName) || machineNameFrom(t(`presets.${draft.osPreset}`)))
  const hostNameInvalid = !libvirtNamePattern.test(hostName)
  const problems = draftProblems(draft, options, false)
  const blocked = hostNameInvalid || Object.keys(problems).length > 0 || options.pools.length === 0
  const blockedText = options.pools.length === 0 ? t('noPools') : t('summary.fixFields')
  const recipe = useMemo(() => recipeOf(draft), [draft])
  const edited = displayName !== '' || hostNameOverride !== null || color !== null || !fieldValuesEqual(draft, blank)

  // The bar may be far from the notice. The XML dialog shows its own.
  useEffect(() => {
    if (failure && !xmlOpen) failureNotice.current?.focus()
  }, [failure, xmlOpen])

  const startOver = () => {
    setDraft(blank)
    setDisplayName('')
    setHostNameOverride(null)
    setColor(null)
    setFailure(null)
  }

  /** A failure belongs to the page or to the dialog, whichever sent the machine. */
  const showXml = (open: boolean) => {
    setFailure(null)
    setXmlOpen(open)
  }

  const create = async (xml: string | null) => {
    if (blocked || pending) return
    setPending(true)
    setFailure(null)
    try {
      const result = await createVirtualMachineAction(hostId, {
        name: hostName,
        displayName: displayName.trim() || null,
        color,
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
    <div className={createPageClassName}>
      <div className={createPageGridClassName}>
        <RecipeForm
          draft={draft}
          options={options}
          problems={problems}
          onChange={setDraft}
          leading={
            <>
              {options.pools.length === 0 ? (
                <Notice
                  tone='warning'
                  title={t('noPools')}
                />
              ) : null}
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
              <NameSection
                displayName={displayName}
                hostName={hostName}
                hostNameInvalid={hostNameInvalid}
                color={color}
                onColorChange={setColor}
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
            </>
          }
        />
        <CreateSummary
          label={t('summary.title')}
          detailsTitle={t('summary.untitled')}
          status={blocked ? blockedText : summary}
          tone={blocked ? 'warning' : 'success'}
          onDiscard={edited && !pending ? startOver : undefined}
          action={{
            label: t('summary.create'),
            shortLabel: t('summary.createShort'),
            pending,
            pendingLabel: t('summary.creating'),
            disabled: blocked,
            onClick: () => void create(null)
          }}
          details={close => (
            <MachineSummary
              name={displayName.trim() || hostName}
              color={color}
              draft={draft}
              options={options}
            >
              <div className='grid grid-cols-[auto_minmax(0,1fr)] gap-2'>
                <Button
                  type='button'
                  variant='secondary'
                  size='sm'
                  disabled={blocked}
                  onClick={() => {
                    close()
                    showXml(true)
                  }}
                >
                  <IconCode aria-hidden />
                  {t('summary.reviewXml')}
                </Button>
                <Button
                  type='button'
                  variant='secondary'
                  size='sm'
                  disabled={Object.keys(draftProblems(draft, options, true)).length > 0}
                  onClick={() => {
                    close()
                    setTemplateOpen(true)
                  }}
                >
                  <IconTemplate aria-hidden />
                  {t('summary.saveTemplate')}
                </Button>
              </div>
              <div className='border-t border-surface-border/45 pt-4'>
                <FormField
                  layout='horizontal'
                  label={t('summary.start')}
                >
                  <Switch
                    checked={start}
                    onCheckedChange={setStart}
                  />
                </FormField>
              </div>
            </MachineSummary>
          )}
        />
      </div>
      <MachineXmlDialog
        open={xmlOpen}
        onOpenChange={showXml}
        hostId={hostId}
        name={hostName}
        recipe={recipe}
        pending={pending}
        failure={failure}
        onEdit={() => setFailure(null)}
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
  return (
    <PageHeader
      page='/machines/new/vm/custom'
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
