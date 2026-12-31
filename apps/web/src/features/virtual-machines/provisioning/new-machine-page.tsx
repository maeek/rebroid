'use client'

import { useMemo, useState } from 'react'
import { libvirtNamePattern, machineNameFrom } from '@rebroid/core/virtual-machines/limits'
import { IconCode, IconTemplate } from '@tabler/icons-react'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { fieldValuesEqual } from '@/components/ui/field-changes'
import { FormField } from '@/components/ui/form-field'
import { FormLoadingBoundary } from '@/components/ui/form-loading-boundary'
import { Notice } from '@/components/ui/notice'
import { Switch } from '@/components/ui/switch'
import { useAction } from '@/hooks/use-action'
import { createVirtualMachineAction } from '@/server/orchestrator/virtual-machines/actions/provisioning-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { virtualMachineViewHref } from '@/shared/model/machines/virtual-machine-links'
import { virtualMachineListQueryKey } from '@/shared/model/virtual-machines/query-keys'
import { CreateSummary, createPageClassName, createPageGridClassName } from '@/shared/ui/create-summary'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { HostSelect } from './host-select'
import { MachineSummary, useMachineSummaryText } from './machine-summary'
import { MachineXmlDialog } from './machine-xml-dialog'
import { NameSection } from './name-section'
import { draftProblems, initialDraft, recipeOf } from './recipe-draft'
import { RecipeForm } from './recipe-form'
import { SaveTemplateDialog } from './save-template-dialog'
import { useMachineCreatedToast } from './use-machine-created-toast'
import { useMachineHost, type NewMachineHosts } from './use-machine-host'
import { useRecipeDraft } from './use-recipe-draft'
import type { MachineColorKey } from '@rebroid/core/machines/colors'

/** The name can be typed at once. The hardware follows when the agent has said what it offers. */
const CreateForm = ({ hosts: source }: { hosts?: NewMachineHosts }) => {
  const t = useTranslations('virtualMachines.provisioning')
  const router = useRouter()
  const queryClient = useQueryClient()
  const { hosts, hostId, setHostId, options, trouble } = useMachineHost(source)
  const { draft, blank, setDraft, startOver: startRecipeOver } = useRecipeDraft(hostId, options, initialDraft)
  const [displayName, setDisplayName] = useState('')
  const [hostNameOverride, setHostNameOverride] = useState<string | null>(null)
  const [color, setColor] = useState<MachineColorKey | null>(null)
  const [start, setStart] = useState(true)
  const [xmlOpen, setXmlOpen] = useState(false)
  const [templateOpen, setTemplateOpen] = useState(false)
  const { run, pending, failure, clearFailure } = useAction()
  const reportCreated = useMachineCreatedToast()
  const summaryText = useMachineSummaryText()

  const hostName =
    hostNameOverride ?? (machineNameFrom(displayName) || (draft ? machineNameFrom(t(`presets.${draft.osPreset}`)) : ''))
  // Until the system is known, an empty name is only one that is still to come.
  const hostNameInvalid = !libvirtNamePattern.test(hostName) && (draft !== null || hostName !== '')
  const problems = draft && options ? draftProblems(draft, options, false) : {}
  const noPools = options?.pools.length === 0
  const blocked = !draft || hostNameInvalid || Object.keys(problems).length > 0 || noPools
  const recipe = useMemo(() => draft && recipeOf(draft), [draft])
  const edited = displayName !== '' || hostNameOverride !== null || color !== null || !fieldValuesEqual(draft, blank)
  const status = () => {
    if (!draft) return t(trouble ? 'loadFailed' : 'summary.loading')
    if (noPools) return t('noPools')
    return blocked ? t('summary.fixFields') : summaryText(draft)
  }

  const startOver = () => {
    startRecipeOver()
    setDisplayName('')
    setHostNameOverride(null)
    setColor(null)
  }

  const showXml = (open: boolean) => {
    clearFailure()
    setXmlOpen(open)
  }

  const create = async (xml: string | null) => {
    if (blocked || !hostId || !recipe) return
    // The XML dialog shows its own failure, because the XML is corrected there.
    await run(
      async () => {
        const created = unwrapActionResult(
          await createVirtualMachineAction({
            hostId,
            machine: {
              name: hostName,
              displayName: displayName.trim() || null,
              color,
              recipe,
              xml,
              start
            }
          })
        )
        const { machine } = created
        await queryClient.invalidateQueries({ queryKey: virtualMachineListQueryKey })
        reportCreated(created, start)
        setXmlOpen(false)
        router.push(virtualMachineViewHref(machine.hostId, machine.uuid))
      },
      xmlOpen ? undefined : { failed: t('createFailed') }
    )
  }

  return (
    <div className={createPageClassName}>
      <div className={createPageGridClassName}>
        <RecipeForm
          draft={draft}
          options={options}
          problems={problems}
          trouble={trouble}
          onChange={setDraft}
          leading={
            <>
              {noPools ? (
                <Notice
                  tone='warning'
                  title={t('noPools')}
                />
              ) : null}
              <NameSection
                displayName={displayName}
                hostName={hostName}
                hostNameError={hostNameInvalid ? t('name.hostNameInvalid') : undefined}
                color={color}
                onColorChange={setColor}
                onDisplayNameChange={setDisplayName}
                onHostNameChange={setHostNameOverride}
              >
                {hosts.length > 1 && hostId ? (
                  <HostSelect
                    hosts={hosts}
                    hostId={hostId}
                    onHostChange={setHostId}
                  />
                ) : null}
              </NameSection>
            </>
          }
        />
        <CreateSummary
          label={t('summary.title')}
          detailsTitle={t('summary.untitled')}
          status={status()}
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
                  disabled={!draft || !options || Object.keys(draftProblems(draft, options, true)).length > 0}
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
      {hostId && draft && recipe ? (
        <>
          <MachineXmlDialog
            open={xmlOpen}
            onOpenChange={showXml}
            hostId={hostId}
            name={hostName}
            recipe={recipe}
            pending={pending}
            failure={failure}
            onEdit={clearFailure}
            onCreate={xml => void create(xml)}
          />
          <SaveTemplateDialog
            open={templateOpen}
            onOpenChange={setTemplateOpen}
            hostId={hostId}
            recipe={recipeOf(draft, { forTemplate: true })}
            suggestedName={displayName.trim()}
          />
        </>
      ) : null}
    </div>
  )
}

const NewMachineHeader = () => {
  const t = useTranslations('virtualMachines.provisioning')
  return (
    <PageHeader
      page='/machines/new/vm/custom'
      description={t('description')}
    />
  )
}

/** Creating a virtual machine from scratch: plain choices first, every libvirt detail one click away. */
export const NewMachinePage = ({ hosts }: { hosts: NewMachineHosts }) => (
  <StandardPage>
    <NewMachineHeader />
    <PageContent>
      <CreateForm hosts={hosts} />
    </PageContent>
  </StandardPage>
)

export const NewMachineLoading = () => (
  <StandardPage>
    <NewMachineHeader />
    <PageContent>
      <FormLoadingBoundary>
        <CreateForm />
      </FormLoadingBoundary>
    </PageContent>
  </StandardPage>
)
