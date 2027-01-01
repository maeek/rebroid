'use client'

import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { libvirtNamePattern } from '@rebroid/core/virtual-machines/limits'
import { IconCode, IconFileImport } from '@tabler/icons-react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { FileDropZone } from '@/components/ui/file-drop-zone'
import { FormField } from '@/components/ui/form-field'
import { FormLoadingBoundary } from '@/components/ui/form-loading-boundary'
import { Notice } from '@/components/ui/notice'
import { Skeleton } from '@/components/ui/skeleton'
import { panelSurfaceClassName } from '@/components/ui/surface'
import { Switch } from '@/components/ui/switch'
import { useAction } from '@/hooks/use-action'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { getBff } from '@/lib/http/bff'
import { cn } from '@/lib/utils'
import { importVirtualMachineAction } from '@/server/orchestrator/virtual-machines/actions/provisioning-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { OwnerSelect } from '@/shared/machine-actions/virtual-machine/owner-select'
import { importDraftParam, removeImportKeyFromUrl } from '@/shared/model/machines/import-draft'
import { virtualMachineViewHref } from '@/shared/model/machines/virtual-machine-links'
import { useShellUser } from '@/shared/model/shell-user-context'
import { virtualMachineAccountsQueryKey, virtualMachineListQueryKey } from '@/shared/model/virtual-machines/query-keys'
import { CreateSummary, createPageClassName, createPageGridClassName } from '@/shared/ui/create-summary'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PickFileButton } from '@/shared/ui/pick-file-button'
import { HostSelect } from '../provisioning/host-select'
import { NameSection } from '../provisioning/name-section'
import { useMachineCreatedToast } from '../provisioning/use-machine-created-toast'
import { useChosenHost, type NewMachineHosts } from '../provisioning/use-machine-host'
import {
  ChangesSection,
  ImportedParts,
  lacksParts,
  ReachingParts,
  ReachSection,
  WarningsSection
} from './import-findings'
import { ImportSummary, useImportHardwareText } from './import-summary'
import { ImportXmlDialog } from './import-xml-dialog'
import { machineImportDrafts, machineXmlAccept, useReadMachineXmlFile } from './machine-xml-file'
import { domainText, useImportPlan, type DomainText } from './use-import-plan'
import type { VirtualMachineAccount } from '@/shared/contracts/virtual-machines-admin'
import type { MachineColorKey } from '@rebroid/core/machines/colors'

/** The accounts that may own the machine. Until they are read, or when they cannot be, only the importing one. */
const useOwnerAccounts = () => {
  const user = useShellUser()
  const { data } = useQuery({
    queryKey: virtualMachineAccountsQueryKey,
    queryFn: ({ signal }) => getBff<VirtualMachineAccount[]>('/api/bff/virtual-machines/accounts', signal),
    staleTime: 60_000
  })
  const own = user?.id ?? ''
  const accounts = data ?? [{ id: own, name: user?.name ?? '', username: user?.name ?? '', canOwn: true }]
  return { own, accounts }
}

type HostChoice = Pick<ReturnType<typeof useChosenHost>, 'hosts' | 'hostId' | 'setHostId'>

type FileReading = { reading: boolean; readFile: (file: File) => void }

/**
 * The machine a file becomes on the chosen host, before it is made. The names start from the file and follow it until
 * they are changed.
 */
const ImportForm = ({
  xml: fileXml,
  hosts,
  hostId,
  setHostId,
  reading,
  readFile
}: { xml: string } & HostChoice & FileReading) => {
  const t = useTranslations('virtualMachines.import')
  const tCreate = useTranslations('virtualMachines.provisioning')
  const router = useRouter()
  const queryClient = useQueryClient()
  const failureText = useFailureText()
  const reportCreated = useMachineCreatedToast()
  const hardwareText = useImportHardwareText()
  const { own, accounts } = useOwnerAccounts()
  const [text, setText] = useState<DomainText>(() => domainText(fileXml))
  const query = useImportPlan(hostId, text)
  const [displayNameOverride, setDisplayName] = useState<string | null>(null)
  const [hostNameOverride, setHostName] = useState<string | null>(null)
  const [ownerOverride, setOwner] = useState<string | null>(null)
  const [color, setColor] = useState<MachineColorKey | null>(null)
  const [start, setStart] = useState(false)
  const [xmlOpen, setXmlOpen] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const { run, pending } = useAction()

  const plan = query.data
  const hostName = hostNameOverride ?? plan?.name ?? ''
  const displayName = displayNameOverride ?? plan?.displayName ?? plan?.name ?? ''
  const shownName = displayName.trim() || hostName
  const owner = accounts.find(({ id }) => id === (ownerOverride ?? own))
  const incomplete = plan !== undefined && lacksParts(plan)
  const starting = start && !incomplete

  const hostNameError = () => {
    if (!plan) return undefined
    if (!libvirtNamePattern.test(hostName)) return tCreate('name.hostNameInvalid')
    // What another name meets on the host is only known when the machine is made.
    return plan.nameTaken && hostName === plan.name ? t('nameTaken') : undefined
  }
  const nameProblem = hostNameError()
  const blocked = !plan || nameProblem !== undefined

  const status = () => {
    if (!plan) return t(query.isError ? 'planFailed' : 'checking')
    return blocked ? tCreate('summary.fixFields') : (hardwareText(plan) ?? shownName)
  }

  const create = async () => {
    if (blocked || !hostId) return
    await run(
      async () => {
        const created = unwrapActionResult(
          await importVirtualMachineAction({
            hostId,
            machine: {
              xml: text.xml,
              name: hostName,
              displayName: shownName === hostName ? null : shownName,
              color,
              ownerUserId: ownerOverride ?? undefined,
              start: starting
            }
          })
        )
        const { machine } = created
        await queryClient.invalidateQueries({ queryKey: virtualMachineListQueryKey })
        reportCreated(created, starting)
        router.push(virtualMachineViewHref(machine.hostId, machine.uuid))
      },
      { failed: tCreate('createFailed') }
    )
  }

  return (
    <div className={createPageClassName}>
      <div className={createPageGridClassName}>
        <div className='grid min-w-0 gap-6'>
          {query.isError ? (
            <Notice
              tone='danger'
              title={t('planFailed')}
              description={failureText.message(query.error)}
              retry={{ onRetry: () => void query.refetch() }}
              actions={
                <Button
                  type='button'
                  variant='outline'
                  onClick={() => setXmlOpen(true)}
                >
                  {t('editXml')}
                </Button>
              }
            />
          ) : null}
          <NameSection
            displayName={displayName}
            host={{ name: hostName, error: nameProblem, onChange: setHostName }}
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
            <OwnerSelect
              accounts={accounts}
              value={ownerOverride ?? own}
              disabled={pending}
              onChange={setOwner}
            />
          </NameSection>
          {plan ? (
            <>
              <ImportedParts plan={plan} />
              <ReachSection reach={plan.reach} />
              <WarningsSection warnings={plan.warnings} />
              <ChangesSection changes={plan.changes} />
            </>
          ) : null}
          {query.isPending ? (
            <Skeleton
              aria-label={t('checking')}
              className='h-48 rounded-panel'
            />
          ) : null}
        </div>
        <CreateSummary
          label={tCreate('summary.title')}
          detailsTitle={tCreate('summary.untitled')}
          status={status()}
          tone={blocked ? 'warning' : 'success'}
          action={{
            label: tCreate('summary.create'),
            shortLabel: tCreate('summary.createShort'),
            pending,
            pendingLabel: tCreate('summary.creating'),
            disabled: blocked,
            onClick: () => {
              if (plan && plan.reach.length > 0) setConfirming(true)
              else void create()
            }
          }}
          details={close => (
            <ImportSummary
              name={shownName}
              color={color}
              plan={plan}
            >
              <div className='flex flex-wrap gap-2'>
                <Button
                  type='button'
                  variant='secondary'
                  size='sm'
                  disabled={pending}
                  onClick={() => {
                    close()
                    setXmlOpen(true)
                  }}
                >
                  <IconCode aria-hidden />
                  {t('editXml')}
                </Button>
                <PickFileButton
                  accept={machineXmlAccept}
                  inputLabel={t('pick.file')}
                  label={t('pick.another')}
                  pendingLabel={t('pick.reading')}
                  pending={reading}
                  disabled={pending}
                  variant='secondary'
                  size='sm'
                  onFile={readFile}
                />
              </div>
              <div className='border-t border-surface-border/45 pt-4'>
                <FormField
                  layout='horizontal'
                  label={tCreate('summary.start')}
                  description={incomplete ? t('startBlocked') : undefined}
                >
                  <Switch
                    checked={starting}
                    disabled={incomplete}
                    onCheckedChange={setStart}
                  />
                </FormField>
              </div>
            </ImportSummary>
          )}
        />
      </div>
      <ImportXmlDialog
        open={xmlOpen}
        onOpenChange={setXmlOpen}
        xml={text.xml}
        onApply={xml => setText(domainText(xml))}
      />
      {plan ? (
        <ConfirmMutationDialog
          open={confirming}
          onOpenChange={setConfirming}
          tone='warning'
          title={t('confirm.title', { name: shownName })}
          description={
            <>
              {t('confirm.description', { host: plan.host.name })}
              {owner && owner.id !== own ? ` ${t('confirm.owner', { owner: owner.name })}` : null}
            </>
          }
          confirmLabel={t('confirm.create')}
          onConfirm={() => {
            setConfirming(false)
            void create()
          }}
        >
          <ReachingParts reach={plan.reach} />
        </ConfirmMutationDialog>
      ) : null}
    </div>
  )
}

/** Where a domain XML is chosen or dropped. */
const FilePicker = ({ reading, readFile }: FileReading) => {
  const t = useTranslations('virtualMachines.import.pick')
  return (
    <FileDropZone
      disabled={reading}
      description={t('file')}
      onFiles={([file]) => readFile(file)}
    >
      <div className={cn(panelSurfaceClassName, 'grid justify-items-center gap-3 px-6 py-12 text-center')}>
        <IconFileImport
          aria-hidden
          className='size-8 text-foreground-muted'
        />
        <h2 className='text-lg font-medium'>{t('title')}</h2>
        <p className='max-w-md text-sm text-foreground-muted'>{t('description')}</p>
        <PickFileButton
          accept={machineXmlAccept}
          inputLabel={t('file')}
          label={t('action')}
          pendingLabel={t('reading')}
          pending={reading}
          variant='primary'
          onFile={readFile}
        />
      </div>
    </FileDropZone>
  )
}

const ImportPageLoading = () => {
  const t = useTranslations('virtualMachines.import')
  return (
    <Skeleton
      aria-label={t('checking')}
      className='h-64 rounded-panel'
    />
  )
}

/** The file: the one handed over from the Machines page, or one chosen here. Another file starts the form over. */
const ImportBody = ({ hosts: source, importKey }: { hosts: NewMachineHosts; importKey?: string }) => {
  const t = useTranslations('virtualMachines.import.pick')
  const { trouble, ...host } = useChosenHost(source)
  const readXml = useReadMachineXmlFile()
  const { run, pending: reading } = useAction()
  const [file, setFile] = useState<DomainText | null>(null)
  const [waiting, setWaiting] = useState(importKey !== undefined)
  const draftRead = useRef(false)

  const takeDraft = useEffectEvent((key: string) => {
    removeImportKeyFromUrl()
    const draft = machineImportDrafts.take(key)
    if (draft) setFile(domainText(draft.text))
    else toast({ title: t('gone'), variant: 'warning' })
    setWaiting(false)
  })
  // The draft is read once, on the first render that names it.
  useEffect(() => {
    if (importKey === undefined || draftRead.current) return
    draftRead.current = true
    takeDraft(importKey)
  }, [importKey])

  const readFile = (picked: File) =>
    void run(async () => {
      const draft = await readXml(picked)
      if (draft) setFile(domainText(draft.text))
    })

  const body = () => {
    // No host, so nothing can be said about the file. The trouble says why.
    if (trouble) return null
    if (waiting) return <ImportPageLoading />
    if (!file)
      return (
        <FilePicker
          reading={reading}
          readFile={readFile}
        />
      )
    return (
      <ImportForm
        key={file.id}
        xml={file.xml}
        {...host}
        reading={reading}
        readFile={readFile}
      />
    )
  }
  return (
    <div className='grid gap-6'>
      {trouble}
      {body()}
    </div>
  )
}

const ImportMachineHeader = () => {
  const t = useTranslations('virtualMachines.import')
  return (
    <PageHeader
      page='/machines/new/vm/import'
      description={t('description')}
    />
  )
}

/** Making a virtual machine from a libvirt domain XML: what the file becomes on a host, and what does not fit there. */
export const ImportMachinePage = ({ hosts, importKey }: { hosts: NewMachineHosts; importKey?: string }) => (
  <StandardPage>
    <ImportMachineHeader />
    <PageContent>
      <ImportBody
        hosts={hosts}
        importKey={importKey}
      />
    </PageContent>
  </StandardPage>
)

export const ImportMachineLoading = () => {
  const handedOver = useSearchParams()?.has(importDraftParam)
  return (
    <StandardPage>
      <ImportMachineHeader />
      <PageContent>
        {handedOver ? (
          <ImportPageLoading />
        ) : (
          <FormLoadingBoundary blank>
            <FilePicker
              reading={false}
              readFile={() => undefined}
            />
          </FormLoadingBoundary>
        )}
      </PageContent>
    </StandardPage>
  )
}
