'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ChoiceTiles } from '@/components/ui/choice-tiles'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { NumberSliderField } from '@/components/ui/number-slider-field'
import { Section } from '@/components/ui/section'
import { Switch } from '@/components/ui/switch'
import { useFailureText } from '@/hooks/use-failure-text'
import { useFormatters } from '@/lib/use-formatters'
import { createContainerWorkspaceAction } from '@/server/orchestrator/container-workspaces/actions'
import { ActionResultError, type ActionError } from '@/shared/actions/action-result'
import { displayNameLength } from '@/shared/model/input-limits'
import { containerWorkspaceHref, containerWorkspaceListQueryKey } from '@/shared/model/machines/container-workspace'
import { pagePath } from '@/shared/navigation/path'
import { CreateSummary, createPageClassName, createPageGridClassName } from '@/shared/ui/create-summary'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { useImageText } from '../use-image-text'
import { WorkspaceGlyph, WorkspaceIconTile } from '../workspace-icon'
import { NewWorkspaceHeader } from './new-workspace-header'
import { memoryMbOf, sizeLimits, sizeStep, sizeText, sizeValue, type SizeDraft } from './workspace-draft'
import type { ContainerWorkspaceCatalog } from '@/shared/contracts/container-workspaces'

const bytesPerMb = 1024 ** 2
const untouched: SizeDraft = { memoryGib: null, cpus: null }

/** What this deployment lacks for containers, told before one is made. */
const DeploymentNotices = ({ catalog }: { catalog: ContainerWorkspaceCatalog }) => {
  const t = useTranslations('containerWorkspaces.create')
  return (
    <>
      {catalog.firewallMissing ? (
        <Notice
          tone='warning'
          title={t('firewallMissing.title')}
          description={t('firewallMissing.description')}
        />
      ) : null}
      {catalog.relayInstalled ? null : (
        <Notice
          tone='warning'
          title={t('relayMissing.title')}
          description={t('relayMissing.description')}
        />
      )}
    </>
  )
}

const CreateForm = ({ catalog }: { catalog: ContainerWorkspaceCatalog }) => {
  const t = useTranslations('containerWorkspaces.create')
  const router = useRouter()
  const queryClient = useQueryClient()
  const failureText = useFailureText()
  const formatters = useFormatters()
  const imageText = useImageText()
  const imagesLabel = useId()
  const [imageId, setImageId] = useState(catalog.images[0].id)
  const [name, setName] = useState('')
  const [size, setSize] = useState(untouched)
  const [startWanted, setStartWanted] = useState(true)
  // A start without the firewall is refused, and the container with it.
  const start = startWanted && !catalog.firewallMissing
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<ActionError | null>(null)
  const failureNotice = useRef<HTMLDivElement>(null)

  const image = catalog.images.find(({ id }) => id === imageId) ?? catalog.images[0]
  const limits = sizeLimits(catalog)
  const text = sizeText(size, image, limits)
  const memoryGib = sizeValue(text.memoryGib, limits.memoryGib)
  const cpus = sizeValue(text.cpus, limits.cpus)
  const memoryMb = memoryGib === null ? null : memoryMbOf(memoryGib)
  const sized = memoryMb !== null && cpus !== null
  const named = name.trim().length >= displayNameLength.min
  const { title } = imageText(image)
  const summary = sized
    ? t('summary.sizeValue', { memory: formatters.memorySize(memoryMb * bytesPerMb), cpus })
    : t('summary.sizeInvalid')
  const status = named ? summary : t('summary.nameMissing')

  // The bar may be far from the notice.
  useEffect(() => {
    if (failure) failureNotice.current?.focus()
  }, [failure])

  const outOfRange = ({ min, max }: { min: number; max: number }) =>
    t('size.outOfRange', { min: formatters.number(min), max: formatters.number(max) })

  const create = async () => {
    if (!named || !sized || pending) return
    setPending(true)
    setFailure(null)
    try {
      const result = await createContainerWorkspaceAction({
        name: name.trim(),
        imageId: image.id,
        memoryMb,
        cpus,
        start
      })
      if (!result.ok) {
        setFailure(result.error)
        return
      }
      await queryClient.invalidateQueries({ queryKey: containerWorkspaceListQueryKey })
      router.push(containerWorkspaceHref(result.data.id))
    } finally {
      setPending(false)
    }
  }

  return (
    <div className={createPageClassName}>
      <div className={createPageGridClassName}>
        <div className='grid min-w-0 gap-5'>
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
          <DeploymentNotices catalog={catalog} />
          <Section
            surface='panel'
            title={<span id={imagesLabel}>{t('imageTitle')}</span>}
          >
            <ChoiceTiles
              aria-labelledby={imagesLabel}
              value={image.id}
              onValueChange={setImageId}
              className='sm:grid-cols-2'
              options={catalog.images.map(option => {
                const words = imageText(option)
                return {
                  value: option.id,
                  title: words.title,
                  detail: words.description,
                  leading: <WorkspaceGlyph imageId={option.id} />
                }
              })}
            />
          </Section>
          <Section
            surface='panel'
            title={t('name')}
          >
            <FormField
              layout='vertical'
              label={t('name')}
              required
            >
              <Input
                value={name}
                maxLength={displayNameLength.max}
                placeholder={t('namePlaceholder')}
                onChange={event => setName(event.target.value)}
              />
            </FormField>
          </Section>
          <Section
            surface='panel'
            title={t('size.title')}
            description={t('size.description', {
              memory: formatters.memorySize(catalog.limits.maxMemoryMb * bytesPerMb),
              cpus: catalog.limits.maxCpus
            })}
          >
            <div className='grid items-start gap-x-6 gap-y-5 md:grid-cols-2'>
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
            </div>
          </Section>
        </div>
        <CreateSummary
          label={t('summary.title')}
          detailsTitle={t('summary.title')}
          status={status}
          tone={named && sized ? 'success' : 'warning'}
          hint={start ? t('summary.download') : undefined}
          action={{
            label: t('summary.create'),
            shortLabel: t('summary.createShort'),
            pending,
            pendingLabel: t('summary.creating'),
            disabled: !named || !sized,
            onClick: () => void create()
          }}
          details={() => (
            <div className='grid gap-4'>
              <div className='flex min-w-0 items-center gap-3'>
                <WorkspaceIconTile imageId={image.id} />
                <strong className='min-w-0 truncate text-base font-medium'>{name.trim() || t('summary.title')}</strong>
              </div>
              <dl className='grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm'>
                <dt className='text-foreground-muted'>{t('summary.image')}</dt>
                <dd className='min-w-0 truncate'>{title}</dd>
                <dt className='text-foreground-muted'>{t('summary.size')}</dt>
                <dd className='min-w-0'>{summary}</dd>
              </dl>
              <div className='border-t border-surface-border/45 pt-4'>
                <FormField
                  layout='horizontal'
                  label={t('summary.start')}
                >
                  <Switch
                    checked={start}
                    disabled={catalog.firewallMissing}
                    onCheckedChange={setStartWanted}
                  />
                </FormField>
              </div>
            </div>
          )}
        />
      </div>
    </div>
  )
}

/** Creating a container workspace: an image, a name and a size that starts at the image's own. */
export const NewWorkspacePage = ({ catalog }: { catalog: ContainerWorkspaceCatalog }) => {
  const t = useTranslations('containerWorkspaces.create')
  return (
    <StandardPage>
      <NewWorkspaceHeader />
      <PageContent>
        {catalog.images.length > 0 ? (
          <CreateForm catalog={catalog} />
        ) : (
          <Notice
            tone='warning'
            title={t('noImages')}
          />
        )}
      </PageContent>
    </StandardPage>
  )
}

export const NewWorkspacePageFailure = ({ requestId }: { requestId?: string }) => {
  const t = useTranslations('containerWorkspaces')
  return (
    <StandardPage>
      <NewWorkspaceHeader />
      <PageContent>
        <PageLoadFailure
          requestId={requestId}
          title={t('create.loadFailed.title')}
          description={t('create.loadFailed.description')}
          backAction={{ label: t('page.backToMachines'), href: pagePath('/machines'), variant: 'ghost' }}
        />
      </PageContent>
    </StandardPage>
  )
}
