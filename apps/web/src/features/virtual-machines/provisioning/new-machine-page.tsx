'use client'

import { useMemo, useState } from 'react'
import { libvirtNamePattern, machineNameFrom } from '@rebroid/core/virtual-machines/limits'
import { IconCode, IconFileImport, IconTemplate } from '@tabler/icons-react'
import { useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { DiffuseTransition } from '@/components/ui/diffuse-transition'
import { fieldValuesEqual } from '@/components/ui/field-changes'
import { FormField } from '@/components/ui/form-field'
import { FormLoadingBoundary } from '@/components/ui/form-loading-boundary'
import { Notice } from '@/components/ui/notice'
import { Switch } from '@/components/ui/switch'
import { useAction } from '@/hooks/use-action'
import { createVirtualMachineAction } from '@/server/orchestrator/virtual-machines/actions/provisioning-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { virtualMachineViewHref } from '@/shared/model/machines/virtual-machine-links'
import { useShellUser } from '@/shared/model/shell-user-context'
import { virtualMachineListQueryKey } from '@/shared/model/virtual-machines/query-keys'
import { pagePath } from '@/shared/navigation/path'
import { CreateSummary, createPageClassName, createPageGridClassName } from '@/shared/ui/create-summary'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { StateIllustration } from '@/shared/ui/state-illustration'
import { useCreateFromTemplate } from './create-from-template'
import { HostSelect } from './host-select'
import { MachineSummary, useMachineSummaryText } from './machine-summary'
import { MachineXmlDialog } from './machine-xml-dialog'
import { NameSection } from './name-section'
import { draftProblems, initialDraft, recipeOf } from './recipe-draft'
import { RecipeForm } from './recipe-form'
import { SaveTemplateDialog } from './save-template-dialog'
import { StartFromLoading, StartFromSection } from './start-from-section'
import { byUse, isUsedUp } from './template-choice'
import { TemplateSummary } from './template-summary'
import { useMachineCreatedToast } from './use-machine-created-toast'
import { useMachineHost, type NewMachineHosts } from './use-machine-host'
import { useMachineTemplates, type MachineTemplatesRead } from './use-machine-templates'
import { useRecipeDraft } from './use-recipe-draft'
import { useTemplateSpec } from './use-template-spec'
import type { VirtualMachineTemplate } from '@/shared/contracts/virtual-machines'
import type { MachineColorKey } from '@rebroid/core/machines/colors'

const startFromState = (templates: readonly VirtualMachineTemplate[] | undefined, failure: unknown) => {
  if (failure) return 'failed'
  return templates?.length === 0 ? null : 'templates'
}

const NoTemplates = () => {
  const t = useTranslations('virtualMachines.newMachine')
  return (
    <div className='grid justify-items-center gap-3 py-12 text-center'>
      <StateIllustration
        kind='inventory'
        size='page'
      />
      <h2 className='text-lg font-medium'>{t('empty')}</h2>
      <p className='max-w-md text-sm text-foreground-muted'>{t('emptyDescription')}</p>
    </div>
  )
}

type Props = {
  /** Left out for an account that only uses templates, which bring their agent along. */
  hosts?: NewMachineHosts
  templates?: MachineTemplatesRead
  /** The template to begin with. */
  templateId?: string
  /** Only administrators make a machine from scratch. */
  administrator: boolean
  /** Whether the account may start machines. Without it the new machine stays off. */
  mayStart: boolean
}

/**
 * The template in the form, or null for a machine from scratch. An account that has to use one begins with the first
 * that it may use.
 */
const useChosenTemplate = ({ templates: source, templateId, administrator }: Props) => {
  const { templates, outdated, failure } = useMachineTemplates(source)
  const [chosenId, choose] = useState(templateId ?? null)
  const usable = byUse(templates ?? []).filter(template => !isUsedUp(template))
  const asked = usable.find(({ id }) => id === chosenId)
  const template = asked ?? (administrator ? null : usable.at(0)) ?? null
  return {
    templates,
    outdated,
    failure,
    template,
    choose,
    /** Whether the hardware is a template's, also while it is not known which. */
    fromTemplate: template !== null || !administrator || (chosenId !== null && outdated)
  }
}

/** The name can be typed at once. The hardware follows when the agent has said what it offers. */
const CreateForm = (props: Props) => {
  const { hosts: source, administrator, mayStart } = props
  const t = useTranslations('virtualMachines.provisioning')
  const tTemplates = useTranslations('virtualMachines.templates')
  const tNew = useTranslations('virtualMachines.newMachine')
  const { templates, outdated, failure: templatesFailure, template, choose, fromTemplate } = useChosenTemplate(props)
  const createFromTemplate = useCreateFromTemplate()
  const spec = useTemplateSpec()
  const router = useRouter()
  const queryClient = useQueryClient()
  const { hosts, hostId, setHostId, options, trouble } = useMachineHost(source)
  const { draft, blank, setDraft, startOver: startRecipeOver } = useRecipeDraft(hostId, options, initialDraft)
  const [displayName, setDisplayName] = useState('')
  const [hostNameOverride, setHostNameOverride] = useState<string | null>(null)
  const [color, setColor] = useState<MachineColorKey | null>(null)
  const [startChosen, setStart] = useState(true)
  const start = mayStart && startChosen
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
  const named = displayName !== '' || color !== null
  const edited = named || (!fromTemplate && (hostNameOverride !== null || !fieldValuesEqual(draft, blank)))
  const status = () => {
    if (!draft) return t(trouble ? 'loadFailed' : 'summary.loading')
    if (noPools) return t('noPools')
    return blocked ? t('summary.fixFields') : summaryText(draft)
  }

  const startOver = () => {
    if (!fromTemplate) startRecipeOver()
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

  const startSwitch = mayStart ? (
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
  ) : null
  const createLabels = {
    label: t('summary.create'),
    shortLabel: t('summary.createShort'),
    pending,
    pendingLabel: t('summary.creating')
  }
  const shared = {
    label: t('summary.title'),
    detailsTitle: t('summary.untitled'),
    onDiscard: edited && !pending ? startOver : undefined
  }
  const fromTemplateStatus = () => {
    if (template) return spec(template)
    return outdated ? t('summary.loading') : tNew('limitReached')
  }

  if (templates?.length === 0 && !outdated && !administrator) return <NoTemplates />
  return (
    <div className={createPageClassName}>
      <div className={createPageGridClassName}>
        <div className='flex min-w-0 flex-col gap-5'>
          <DiffuseTransition
            state={startFromState(templates, templatesFailure)}
            gap='1.25rem'
          >
            {templatesFailure ? (
              <Notice
                tone='warning'
                title={tTemplates('loadFailureTitle')}
                requestId={templatesFailure.requestId}
                retry={{ onRetry: () => router.refresh() }}
              />
            ) : null}
            {templates?.length ? (
              <StartFromSection
                templates={templates}
                chosen={template}
                mayStartFromScratch={administrator}
                disabled={pending}
                onChoose={choose}
              />
            ) : null}
            {templates || templatesFailure ? null : <StartFromLoading />}
          </DiffuseTransition>
          {fromTemplate ? (
            <NameSection
              displayName={displayName}
              placeholder={template?.name ?? ''}
              color={color}
              onColorChange={setColor}
              onDisplayNameChange={setDisplayName}
            />
          ) : (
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
                    host={{
                      name: hostName,
                      error: hostNameInvalid ? t('name.hostNameInvalid') : undefined,
                      onChange: setHostNameOverride
                    }}
                    color={color}
                    onColorChange={setColor}
                    onDisplayNameChange={setDisplayName}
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
          )}
        </div>
        {fromTemplate ? (
          <CreateSummary
            {...shared}
            status={fromTemplateStatus()}
            tone={template ? 'success' : 'warning'}
            action={{
              ...createLabels,
              // A template that this browser saw last may have changed since.
              disabled: !template || outdated,
              onClick: () => {
                if (template)
                  void run(() => createFromTemplate(template.id, { name: displayName, color, start }), {
                    failed: t('createFailed')
                  })
              }
            }}
            details={() => (
              <TemplateSummary
                name={displayName.trim()}
                color={color}
                template={template}
              >
                {startSwitch}
              </TemplateSummary>
            )}
          />
        ) : (
          <CreateSummary
            {...shared}
            status={status()}
            tone={blocked ? 'warning' : 'success'}
            action={{
              ...createLabels,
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
                {startSwitch}
              </MachineSummary>
            )}
          />
        )}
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

const NewMachineHeader = ({ administrator }: { administrator: boolean }) => {
  const t = useTranslations('virtualMachines')
  return (
    <PageHeader
      page='/machines/new/vm'
      description={t(administrator ? 'provisioning.description' : 'newMachine.templatesDescription')}
      actions={
        administrator ? (
          <>
            <Button
              variant='secondary'
              asChild
            >
              <Link href={pagePath('/machines/new/vm/import')}>
                <IconFileImport aria-hidden />
                {t('newMachine.import')}
              </Link>
            </Button>
            <Button
              variant='secondary'
              asChild
            >
              <Link href={pagePath('/admin/virtual-machines/templates')}>
                <IconTemplate aria-hidden />
                {t('newMachine.manageTemplates')}
              </Link>
            </Button>
          </>
        ) : null
      }
    />
  )
}

/**
 * Creating a virtual machine. From scratch it has plain choices first and every libvirt detail one click away; from a
 * template only its name and color are left to choose.
 */
export const NewMachinePage = (props: Props) => (
  <StandardPage>
    <NewMachineHeader administrator={props.administrator} />
    <PageContent>
      <CreateForm {...props} />
    </PageContent>
  </StandardPage>
)

export const NewMachineLoading = () => {
  const administrator = useShellUser()?.isPlatformAdmin ?? false
  return (
    <StandardPage>
      <NewMachineHeader administrator={administrator} />
      <PageContent>
        <FormLoadingBoundary blank>
          <CreateForm
            administrator={administrator}
            mayStart={administrator}
          />
        </FormLoadingBoundary>
      </PageContent>
    </StandardPage>
  )
}
