'use client'

import { useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { DialogHeader } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { Disclosure, DisclosureChevron, DisclosureSummary } from '@/components/ui/disclosure'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { NumberSliderField } from '@/components/ui/number-slider-field'
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle,
  useResponsiveDialogMode
} from '@/components/ui/responsive-dialog'
import { Switch } from '@/components/ui/switch'
import { useFailureText } from '@/hooks/use-failure-text'
import { useFormatters } from '@/lib/use-formatters'
import { cn } from '@/lib/utils'
import { createContainerWorkspaceAction } from '@/server/orchestrator/container-workspaces/actions'
import { ActionResultError } from '@/shared/actions/action-result'
import { displayNameLength } from '@/shared/model/input-limits'
import { containerWorkspaceHref, containerWorkspaceListQueryKey } from '@/shared/model/machines/container-workspace'
import { useImageDescription } from '../use-image-description'
import { WorkspaceIconTile } from '../workspace-icon'
import { memoryMbOf, sizeLimits, sizeStep, sizeText, sizeValue, type SizeDraft } from './workspace-draft'
import type { ContainerWorkspaceCatalog, ContainerWorkspaceCatalogImage } from '@/shared/contracts/container-workspaces'

const bytesPerMb = 1024 ** 2
const untouched: SizeDraft = { memoryGib: null, cpus: null }

const Body = ({ children }: { children: ReactNode }) => {
  const mode = useResponsiveDialogMode()
  return <div className={cn('grid gap-4', mode === 'drawer' && 'min-h-0 overflow-y-auto px-5 pb-5')}>{children}</div>
}

/** Its draft lives as long as one opening of the dialog. */
const CreateForm = ({
  catalog,
  image,
  pending,
  onPendingChange
}: {
  catalog: ContainerWorkspaceCatalog
  image: ContainerWorkspaceCatalogImage
  pending: boolean
  onPendingChange: (pending: boolean) => void
}) => {
  const t = useTranslations('containerWorkspaces.create')
  const router = useRouter()
  const queryClient = useQueryClient()
  const failureText = useFailureText()
  const formatters = useFormatters()
  const [name, setName] = useState('')
  const [size, setSize] = useState(untouched)
  const [startWanted, setStartWanted] = useState(true)
  const [failure, setFailure] = useState<unknown>(null)
  // A start without the firewall is refused, and the container with it.
  const start = startWanted && !catalog.firewallMissing

  const limits = sizeLimits(catalog)
  const text = sizeText(size, image, limits)
  const memoryGib = sizeValue(text.memoryGib, limits.memoryGib)
  const cpus = sizeValue(text.cpus, limits.cpus)
  const sized = memoryGib !== null && cpus !== null
  const typedName = name.trim()
  const named = typedName === '' || typedName.length >= displayNameLength.min

  const outOfRange = ({ min, max }: { min: number; max: number }) =>
    t('size.outOfRange', { min: formatters.number(min), max: formatters.number(max) })

  const create = async () => {
    if (!sized || !named || pending) return
    onPendingChange(true)
    setFailure(null)
    try {
      const result = await createContainerWorkspaceAction({
        name: typedName || image.name,
        imageId: image.id,
        memoryMb: memoryMbOf(memoryGib),
        cpus,
        start
      })
      if (!result.ok) throw new ActionResultError(result.error)
      await queryClient.invalidateQueries({ queryKey: containerWorkspaceListQueryKey })
      // Stays pending until the page of the container replaces this one, so that it is not created twice.
      router.push(containerWorkspaceHref(result.data.id))
    } catch (error) {
      setFailure(error)
      onPendingChange(false)
    }
  }

  return (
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
        label={t('name')}
        error={named ? undefined : t('nameTooShort', { min: displayNameLength.min })}
      >
        <Input
          value={name}
          maxLength={displayNameLength.max}
          placeholder={image.name}
          onChange={event => setName(event.target.value)}
        />
      </FormField>
      <Disclosure>
        <DisclosureSummary className='flex cursor-pointer list-none items-center gap-2 rounded-control py-1 text-sm'>
          <DisclosureChevron direction='right' />
          <span className='font-medium'>{t('options')}</span>
          <span className='ms-auto text-foreground-muted'>
            {sized
              ? t('size.value', { memory: formatters.memorySize(memoryMbOf(memoryGib) * bytesPerMb), cpus })
              : t('size.invalid')}
          </span>
        </DisclosureSummary>
        <div className='grid gap-4 pt-3'>
          <FormField
            layout='vertical'
            label={t('size.memory')}
            error={memoryGib === null ? outOfRange(limits.memoryGib) : undefined}
          >
            <NumberSliderField
              layout='side-by-side'
              rangeLabel={t('size.memory')}
              value={text.memoryGib}
              min={limits.memoryGib.min}
              max={limits.memoryGib.max}
              step={sizeStep.memoryGib}
              inputSuffix='GiB'
              suffix=' GiB'
              onValueChange={value => setSize({ ...size, memoryGib: value })}
            />
          </FormField>
          <FormField
            layout='vertical'
            label={t('size.cpus')}
            error={cpus === null ? outOfRange(limits.cpus) : undefined}
          >
            <NumberSliderField
              layout='side-by-side'
              rangeLabel={t('size.cpus')}
              value={text.cpus}
              min={limits.cpus.min}
              max={limits.cpus.max}
              step={sizeStep.cpus}
              onValueChange={value => setSize({ ...size, cpus: value })}
            />
          </FormField>
          <p className='text-xs text-foreground-muted'>
            {t('size.description', {
              memory: formatters.memorySize(catalog.limits.maxMemoryMb * bytesPerMb),
              cpus: catalog.limits.maxCpus
            })}
          </p>
          <FormField
            layout='horizontal'
            label={t('startNow')}
          >
            <Switch
              checked={start}
              disabled={catalog.firewallMissing}
              onCheckedChange={setStartWanted}
            />
          </FormField>
        </div>
      </Disclosure>
      <ul className='grid list-disc gap-1 ps-5 text-sm text-foreground-muted'>
        <li>{t('facts.download', { size: formatters.number(image.downloadMb) })}</li>
        <li>{t('facts.home')}</li>
        {catalog.idleMinutes === null ? null : <li>{t('facts.idle', { minutes: catalog.idleMinutes })}</li>}
      </ul>
      {failure ? (
        <Notice
          tone='danger'
          title={failureText.message(failure)}
          requestId={failure instanceof ActionResultError ? failure.failure.requestId : undefined}
        />
      ) : null}
      <DialogActions
        submitLabel={start ? t('start') : t('create')}
        pending={pending}
        pendingLabel={start ? t('starting') : t('creating')}
        disabled={!sized || !named}
      />
    </form>
  )
}

/** The last step of a new container: a name and a size, both already filled in. */
export const NewWorkspaceDialog = ({
  catalog,
  image,
  onClose
}: {
  catalog: ContainerWorkspaceCatalog
  image: ContainerWorkspaceCatalogImage | null
  onClose: () => void
}) => {
  const descriptionOf = useImageDescription()
  const [pending, setPending] = useState(false)
  // Keeps the app in the dialog while it closes.
  const [shown, setShown] = useState(image)
  if (image && image !== shown) setShown(image)

  return (
    <ResponsiveDialog
      open={image !== null}
      onOpenChange={open => {
        if (!open && !pending) onClose()
      }}
      onOpenChangeComplete={open => {
        if (!open) setShown(null)
      }}
    >
      <ResponsiveDialogContent
        dialogClassName='sm:max-w-md'
        drawerClassName='max-h-[92dvh]'
      >
        {shown ? (
          <Body>
            <DialogHeader>
              <div className='flex min-w-0 items-center gap-3 pe-8'>
                <WorkspaceIconTile imageId={shown.id} />
                <div className='grid min-w-0 text-start'>
                  <ResponsiveDialogTitle className='[overflow-wrap:anywhere]'>{shown.name}</ResponsiveDialogTitle>
                  <ResponsiveDialogDescription>{descriptionOf(shown.id)}</ResponsiveDialogDescription>
                </div>
              </div>
            </DialogHeader>
            <CreateForm
              key={shown.id}
              catalog={catalog}
              image={shown}
              pending={pending}
              onPendingChange={setPending}
            />
          </Body>
        ) : null}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}
