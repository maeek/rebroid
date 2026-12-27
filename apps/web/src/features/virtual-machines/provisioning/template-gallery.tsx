'use client'

import { useState } from 'react'
import { IconAdjustmentsHorizontal, IconChevronRight, IconTemplate } from '@tabler/icons-react'
import { useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DialogHeader } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle,
  useResponsiveDialogMode
} from '@/components/ui/responsive-dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { focusRingClassName, panelSurfaceClassName } from '@/components/ui/surface'
import { Switch } from '@/components/ui/switch'
import { useFailureText } from '@/hooks/use-failure-text'
import { formatMemorySize } from '@/lib/format-bytes'
import { cn } from '@/lib/utils'
import { createVirtualMachineFromTemplateAction } from '@/server/orchestrator/virtual-machines/actions/provisioning-actions'
import { ActionResultError, type ActionError } from '@/shared/actions/action-result'
import { virtualMachineViewHref } from '@/shared/model/machines/virtual-machine-links'
import { machineIconFor } from '@/shared/model/virtual-machines/os-preset-icons'
import { virtualMachineListQueryKey } from '@/shared/model/virtual-machines/query-keys'
import { pagePath } from '@/shared/navigation/path'
import { MachineColorField } from '@/shared/ui/machine-icon/machine-color-picker'
import { MachineIconTile } from '@/shared/ui/machine-icon/machine-icon'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { StateIllustration } from '@/shared/ui/state-illustration'
import { useMemoryText } from './recipe-form'
import { useMachineCreatedToast } from './use-machine-created-toast'
import { machineTemplatesQueryKey, useMachineTemplates } from './use-machine-templates'
import type { VirtualMachineTemplate, VirtualMachineTemplateList } from '@/shared/contracts/virtual-machines'
import type { MachineColorKey } from '@rebroid/core/machines/colors'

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

const Body = ({ children }: { children: React.ReactNode }) => {
  const mode = useResponsiveDialogMode()
  return <div className={cn('grid gap-4', mode === 'drawer' && 'min-h-0 overflow-y-auto px-5 pb-5')}>{children}</div>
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
  const router = useRouter()
  const queryClient = useQueryClient()
  const failureText = useFailureText()
  const spec = useTemplateSpec()
  const [name, setName] = useState('')
  const [color, setColor] = useState<MachineColorKey | null>(null)
  const [startChosen, setStartChosen] = useState(true)
  const start = mayStart && startChosen
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<ActionError | null>(null)
  const [shown, setShown] = useState(template)
  const reportCreated = useMachineCreatedToast()
  if (template && template !== shown) setShown(template)

  const create = async () => {
    if (!shown || pending) return
    setPending(true)
    setFailure(null)
    try {
      const result = await createVirtualMachineFromTemplateAction(shown.id, {
        displayName: name.trim() || null,
        color,
        start
      })
      if (!result.ok) {
        setFailure(result.error)
        return
      }
      const { machine } = result.data
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: virtualMachineListQueryKey }),
        queryClient.invalidateQueries({ queryKey: machineTemplatesQueryKey })
      ])
      reportCreated(result.data, start)
      onOpenChange(false)
      router.push(virtualMachineViewHref(machine.hostId, machine.uuid))
    } finally {
      setPending(false)
    }
  }

  return (
    <ResponsiveDialog
      open={template !== null}
      onOpenChange={next => {
        if (!pending) onOpenChange(next)
      }}
      onOpenChangeComplete={next => {
        if (next) return
        setName('')
        setColor(null)
        setStartChosen(true)
        setFailure(null)
      }}
    >
      <ResponsiveDialogContent
        dialogClassName='sm:max-w-md'
        drawerClassName='max-h-[92dvh]'
      >
        <Body>
          <DialogHeader>
            <ResponsiveDialogTitle className='pe-8'>
              {t('newMachine.dialog.title', { name: shown?.name ?? '' })}
            </ResponsiveDialogTitle>
            <ResponsiveDialogDescription>{t('newMachine.dialog.description')}</ResponsiveDialogDescription>
          </DialogHeader>
          {shown ? (
            <div className='flex items-center gap-3 rounded-control bg-surface-band p-3'>
              <MachineIconTile
                icon={machineIconFor(shown.summary.osPreset)}
                name={name.trim() || shown.name}
                color={color}
              />
              <div className='grid min-w-0'>
                <span className='truncate text-sm font-medium'>
                  {t(`provisioning.presets.${shown.summary.osPreset}`)}
                </span>
                <span className='truncate text-xs text-foreground-muted'>{spec(shown)}</span>
              </div>
            </div>
          ) : null}
          <form
            noValidate
            className='grid gap-4'
            onSubmit={event => {
              event.preventDefault()
              void create()
            }}
          >
            <FormField
              layout='vertical'
              label={t('newMachine.dialog.name')}
            >
              <Input
                value={name}
                maxLength={64}
                placeholder={shown?.name}
                onChange={event => setName(event.target.value)}
              />
            </FormField>
            <MachineColorField
              name={name.trim() || (shown?.name ?? '')}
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
            {failure ? (
              <Notice
                tone='danger'
                title={failureText.message(new ActionResultError(failure))}
                requestId={failure.requestId}
              />
            ) : null}
            <DialogActions
              submitLabel={t('newMachine.dialog.create')}
              pending={pending}
              pendingLabel={t('newMachine.dialog.creating')}
            />
          </form>
        </Body>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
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

/**
 * Where a new virtual machine starts: the templates the account may use, and for administrators also a machine
 * from scratch and the way to the templates themselves.
 */
export const TemplateGallery = ({
  initial,
  isAdmin,
  mayStart
}: {
  initial: VirtualMachineTemplateList
  isAdmin: boolean
  mayStart: boolean
}) => {
  const t = useTranslations('virtualMachines')
  const query = useMachineTemplates(initial)
  const [chosen, setChosen] = useState<VirtualMachineTemplate | null>(null)
  const templates = query.data?.templates ?? []
  return (
    <StandardPage>
      <PageHeader
        page='/machines/new/vm'
        description={templates.length > 0 ? t('newMachine.templatesDescription') : undefined}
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
        {templates.length === 0 && !isAdmin ? (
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
              <Link
                href={pagePath('/machines/new/vm/custom')}
                className={cardClassName}
              >
                <span className='flex min-w-0 items-center gap-3'>
                  <span className='inline-flex size-10 shrink-0 items-center justify-center rounded-control bg-primary/12 text-primary'>
                    <IconAdjustmentsHorizontal
                      aria-hidden
                      className='size-5'
                    />
                  </span>
                  <strong className='truncate font-medium'>{t('newMachine.scratch')}</strong>
                  <IconChevronRight
                    aria-hidden
                    className='ms-auto size-4 shrink-0 text-foreground-muted group-hover:text-foreground'
                  />
                </span>
                <span className='text-sm text-foreground-muted'>{t('newMachine.scratchDescription')}</span>
              </Link>
            ) : null}
            {templates.map(template => (
              <TemplateCard
                key={template.id}
                template={template}
                onChoose={setChosen}
              />
            ))}
          </div>
        )}
        <CreateFromTemplateDialog
          template={chosen}
          mayStart={mayStart}
          onOpenChange={open => {
            if (!open) setChosen(null)
          }}
        />
      </PageContent>
    </StandardPage>
  )
}

export const TemplateGalleryLoading = () => {
  return (
    <StandardPage>
      <PageHeader page='/machines/new/vm' />
      <PageContent>
        <div
          aria-hidden
          className='grid gap-4 sm:grid-cols-2 xl:grid-cols-3'
        >
          {[0, 1, 2].map(index => (
            <div
              key={index}
              className={cn(panelSurfaceClassName, 'grid min-h-36 gap-3 p-5 sm:p-6')}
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
      </PageContent>
    </StandardPage>
  )
}
