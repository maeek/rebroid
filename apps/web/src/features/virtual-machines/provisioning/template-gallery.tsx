'use client'

import { useState } from 'react'
import { IconAdjustmentsHorizontal, IconChevronRight, IconFileImport, IconTemplate } from '@tabler/icons-react'
import { useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { focusRingClassName, panelSurfaceClassName } from '@/components/ui/surface'
import { Switch } from '@/components/ui/switch'
import { useAction } from '@/hooks/use-action'
import { useDialogPayload } from '@/hooks/use-dialog-payload'
import { formatMemorySize } from '@/lib/format-bytes'
import { cn } from '@/lib/utils'
import { createVirtualMachineFromTemplateAction } from '@/server/orchestrator/virtual-machines/actions/provisioning-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { virtualMachineViewHref } from '@/shared/model/machines/virtual-machine-links'
import { useShellUser } from '@/shared/model/shell-user-context'
import { machineIconFor } from '@/shared/model/virtual-machines/os-preset-icons'
import { virtualMachineListQueryKey } from '@/shared/model/virtual-machines/query-keys'
import { pagePath } from '@/shared/navigation/path'
import { ActionsWait, useActionsWait } from '@/shared/ui/actions-wait'
import { MachineColorField } from '@/shared/ui/machine-icon/machine-color-picker'
import { MachineIconTile } from '@/shared/ui/machine-icon/machine-icon'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { StateIllustration } from '@/shared/ui/state-illustration'
import { useMemoryText } from './recipe-form'
import { useMachineCreatedToast } from './use-machine-created-toast'
import { machineTemplatesQueryKey, useMachineTemplates, type MachineTemplatesRead } from './use-machine-templates'
import type { VirtualMachineTemplate } from '@/shared/contracts/virtual-machines'
import type { MachineColorKey } from '@rebroid/core/machines/colors'
import type { Route } from 'next'

const cardClassName = cn(
  panelSurfaceClassName,
  focusRingClassName,
  'group grid min-h-36 min-w-0 cursor-pointer grid-rows-[auto_1fr_auto] gap-3 p-5 text-start sm:p-6',
  // The same card and hover as the New machine chooser it continues from.
  'hover:border-control-border-strong/50 hover:bg-surface-band motion-safe:transition-colors',
  'disabled:pointer-events-none disabled:opacity-55'
)

/** One line about a template's hardware: "2 vCPUs · 4 GiB · 25 GiB disk". */
export const useTemplateSpec = () => {
  const t = useTranslations('virtualMachines')
  const memoryText = useMemoryText()
  const locale = useLocale()
  return (template: VirtualMachineTemplate) => {
    const { summary } = template
    const parts = [t('provisioning.size.spec', { vcpus: summary.vcpus, memory: memoryText(summary.memoryMib) })]
    if (summary.diskSource === 'new' && summary.diskBytes) {
      parts.push(t('templates.summary.disk.new', { size: formatMemorySize(summary.diskBytes, locale) }))
    } else if (summary.diskSource === 'clone' || summary.diskSource === 'existing') {
      parts.push(t(`templates.summary.disk.${summary.diskSource}`))
    } else parts.push(t('templates.summary.disk.none'))
    return parts.join(' · ')
  }
}

const CreateFromTemplateForm = ({
  template,
  mayStart,
  close
}: {
  template: VirtualMachineTemplate
  mayStart: boolean
  close: () => void
}) => {
  const t = useTranslations('virtualMachines')
  // The machine can be named already, and is created once the template is current.
  const waiting = useActionsWait()
  const router = useRouter()
  const queryClient = useQueryClient()
  const spec = useTemplateSpec()
  const [name, setName] = useState('')
  const [color, setColor] = useState<MachineColorKey | null>(null)
  const [startChosen, setStartChosen] = useState(true)
  const start = mayStart && startChosen
  const { run, pending, failure } = useAction()
  const reportCreated = useMachineCreatedToast()
  const shownName = name.trim() || template.name

  const create = () =>
    run(async () => {
      const created = unwrapActionResult(
        await createVirtualMachineFromTemplateAction({
          templateId: template.id,
          machine: {
            displayName: name.trim() || null,
            color,
            start
          }
        })
      )
      const { machine } = created
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: virtualMachineListQueryKey }),
        queryClient.invalidateQueries({ queryKey: machineTemplatesQueryKey })
      ])
      reportCreated(created, start)
      close()
      router.push(virtualMachineViewHref(machine.hostId, machine.uuid))
    })

  return (
    <DialogForm
      submitLabel={t('newMachine.dialog.create')}
      pendingLabel={t('newMachine.dialog.creating')}
      pending={pending}
      submitDisabled={waiting}
      failure={failure}
      onSubmit={() => void create()}
    >
      <div className='flex items-center gap-3 rounded-control bg-surface-band p-3'>
        <MachineIconTile
          icon={machineIconFor(template.summary.osPreset)}
          name={shownName}
          color={color}
        />
        <div className='grid min-w-0'>
          <span className='truncate text-sm font-medium'>{t(`provisioning.presets.${template.summary.osPreset}`)}</span>
          <span className='truncate text-xs text-foreground-muted'>{spec(template)}</span>
        </div>
      </div>
      <FormField
        layout='vertical'
        label={t('newMachine.dialog.name')}
      >
        <Input
          value={name}
          maxLength={64}
          placeholder={template.name}
          onChange={event => setName(event.target.value)}
        />
      </FormField>
      <MachineColorField
        name={shownName}
        value={color}
        disabled={pending}
        onChange={setColor}
      />
      {mayStart ? (
        <label className='flex items-center justify-between gap-3 text-sm'>
          {t('newMachine.dialog.start')}
          <Switch
            checked={start}
            onCheckedChange={setStartChosen}
          />
        </label>
      ) : null}
    </DialogForm>
  )
}

export const CreateFromTemplateDialog = ({
  template,
  mayStart,
  onOpenChange
}: {
  template: VirtualMachineTemplate | null
  /** Whether the account may start machines. Without it the new machine stays off. */
  mayStart: boolean
  onOpenChange: (open: boolean) => void
}) => {
  const t = useTranslations('virtualMachines')
  const { payload: shown, onOpenChangeComplete } = useDialogPayload(template)
  return (
    <FormDialog
      open={template !== null}
      onOpenChange={onOpenChange}
      onClosed={() => onOpenChangeComplete(false)}
      size='md'
      title={t('newMachine.dialog.title', { name: shown?.name ?? '' })}
      description={t('newMachine.dialog.description')}
    >
      {shown ? (
        <CreateFromTemplateForm
          template={shown}
          mayStart={mayStart}
          close={() => onOpenChange(false)}
        />
      ) : null}
    </FormDialog>
  )
}

const TemplateCard = ({
  template,
  onChoose
}: {
  template: VirtualMachineTemplate
  onChoose: (template: VirtualMachineTemplate) => void
}) => {
  const t = useTranslations('virtualMachines')
  const spec = useTemplateSpec()
  const limit = template.maxPerUser
  const reached = limit !== null && template.ownedByCaller >= limit
  return (
    <button
      type='button'
      className={cardClassName}
      disabled={reached}
      onClick={() => onChoose(template)}
    >
      <span className='flex min-w-0 items-center gap-3'>
        <MachineIconTile
          icon={machineIconFor(template.summary.osPreset)}
          name={template.name}
          className='size-10'
          glyphClassName='size-5'
        />
        <span className='grid min-w-0'>
          <strong className='truncate font-medium'>{template.name}</strong>
          <span className='truncate text-xs text-foreground-muted'>
            {t(`provisioning.presets.${template.summary.osPreset}`)}
          </span>
        </span>
        <IconChevronRight
          aria-hidden
          className='ms-auto size-4 shrink-0 text-foreground-muted group-hover:text-foreground'
        />
      </span>
      <span className='line-clamp-2 text-sm text-foreground-muted'>{template.description}</span>
      <span className='flex flex-wrap items-center gap-2 text-xs'>
        <span className='text-foreground-muted'>{spec(template)}</span>
        {limit !== null ? (
          <Badge
            variant={reached ? 'warning' : 'neutral'}
            className='ms-auto'
          >
            {reached
              ? t('newMachine.limitReached')
              : t('newMachine.used', { used: String(template.ownedByCaller), limit: String(limit) })}
          </Badge>
        ) : null}
        {!template.enabled ? <Badge variant='neutral'>{t('newMachine.hidden')}</Badge> : null}
      </span>
    </button>
  )
}

/** A way to a machine that no template describes. */
const OwnMachineCard = ({
  href,
  Icon,
  title,
  description
}: {
  href: Route
  Icon: typeof IconFileImport
  title: string
  description: string
}) => (
  <Link
    href={href}
    className={cardClassName}
  >
    <span className='flex min-w-0 items-center gap-3'>
      <span className='inline-flex size-10 shrink-0 items-center justify-center rounded-control bg-primary/12 text-primary'>
        <Icon
          aria-hidden
          className='size-5'
        />
      </span>
      <strong className='truncate font-medium'>{title}</strong>
      <IconChevronRight
        aria-hidden
        className='ms-auto size-4 shrink-0 text-foreground-muted group-hover:text-foreground'
      />
    </span>
    <span className='text-sm text-foreground-muted'>{description}</span>
  </Link>
)

/**
 * Where a new virtual machine starts: the templates the account may use, and for administrators also a machine
 * from scratch or from a file, and the way to the templates themselves.
 */
export const TemplateGallery = ({
  source,
  isAdmin,
  mayStart
}: {
  /** Without it the page is loading, with the templates this browser saw last. */
  source?: MachineTemplatesRead
  isAdmin: boolean
  mayStart: boolean
}) => {
  const t = useTranslations('virtualMachines')
  const { templates, outdated, failure } = useMachineTemplates(source)
  const [chosenId, setChosenId] = useState<string | null>(null)
  const chosen = templates?.find(template => template.id === chosenId) ?? null
  return (
    <StandardPage>
      <PageHeader
        page='/machines/new/vm'
        description={templates?.length === 0 ? undefined : t('newMachine.templatesDescription')}
        actions={
          isAdmin ? (
            <Button
              variant='secondary'
              asChild
            >
              <Link href={pagePath('/admin/virtual-machines/templates')}>
                <IconTemplate aria-hidden />
                {t('newMachine.manageTemplates')}
              </Link>
            </Button>
          ) : null
        }
      />
      <PageContent>
        {failure ? (
          <PageLoadFailure
            title={t('templates.loadFailureTitle')}
            failure={failure}
          />
        ) : null}
        {templates?.length === 0 && !isAdmin ? (
          <div className='grid justify-items-center gap-3 py-12 text-center'>
            <StateIllustration
              kind='inventory'
              size='page'
            />
            <h2 className='text-lg font-medium'>{t('newMachine.empty')}</h2>
            <p className='max-w-md text-sm text-foreground-muted'>{t('newMachine.emptyDescription')}</p>
          </div>
        ) : (
          <div className='grid gap-4 sm:grid-cols-2 xl:grid-cols-3'>
            {isAdmin ? (
              <>
                <OwnMachineCard
                  href={pagePath('/machines/new/vm/custom')}
                  Icon={IconAdjustmentsHorizontal}
                  title={t('newMachine.scratch')}
                  description={t('newMachine.scratchDescription')}
                />
                <OwnMachineCard
                  href={pagePath('/machines/new/vm/import')}
                  Icon={IconFileImport}
                  title={t('newMachine.import')}
                  description={t('newMachine.importDescription')}
                />
              </>
            ) : null}
            {templates?.map(template => (
              <TemplateCard
                key={template.id}
                template={template}
                onChoose={({ id }) => setChosenId(id)}
              />
            ))}
            {templates || failure
              ? null
              : [0, 1].map(index => (
                  <div
                    key={index}
                    aria-hidden
                    className={cn(panelSurfaceClassName, 'grid min-h-36 grid-rows-[auto_1fr_auto] gap-3 p-5 sm:p-6')}
                  >
                    <div className='flex items-center gap-3'>
                      <Skeleton className='size-10 rounded-control' />
                      <Skeleton className='h-4 w-32' />
                    </div>
                    <Skeleton className='h-4 w-full' />
                    <Skeleton className='h-3 w-40' />
                  </div>
                ))}
          </div>
        )}
        <ActionsWait waiting={outdated}>
          <CreateFromTemplateDialog
            template={chosen}
            mayStart={mayStart}
            onOpenChange={open => {
              if (!open) setChosenId(null)
            }}
          />
        </ActionsWait>
      </PageContent>
    </StandardPage>
  )
}

/** The page before the server has checked it, for the account the shell knows. */
export const TemplateGalleryLoading = () => (
  <TemplateGallery
    isAdmin={useShellUser()?.isPlatformAdmin ?? false}
    mayStart={false}
  />
)
