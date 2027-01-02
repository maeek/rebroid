'use client'

import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { useFormatters } from '@/lib/use-formatters'
import { choiceOf, countOf, imageBytes } from './clean-up-amounts'
import type { DockerCleanUpPreview } from '@rebroid/core/contracts/docker-clean-up'

/** Names every kind that goes, and what is lost with it. */
export const CleanUpDialog = ({
  hostName,
  preview,
  open,
  pending,
  onConfirm,
  onOpenChange
}: {
  /** Left out while there is only one host. */
  hostName?: string
  preview: DockerCleanUpPreview
  open: boolean
  pending: boolean
  onConfirm: () => void
  onOpenChange: (open: boolean) => void
}) => {
  const t = useTranslations('platformCleanUp.confirm')
  const { bytes } = useFormatters()
  const size = (value: number) => bytes(value, { precision: 'compact' })
  const { containers, networks, images, volumes, buildCache } = preview
  return (
    <ConfirmMutationDialog
      open={open}
      onOpenChange={onOpenChange}
      title={hostName === undefined ? t('title') : t('titleOn', { host: hostName })}
      description={t('description')}
      confirmLabel={t('submit', { count: countOf(choiceOf(preview)) })}
      pending={pending}
      pendingLabel={t('pending')}
      onConfirm={onConfirm}
    >
      <ul className='grid list-disc gap-1.5 pl-5 text-sm marker:text-foreground-muted'>
        {containers.length ? <li>{t('containers', { count: containers.length })}</li> : null}
        {networks.length ? <li>{t('networks', { count: networks.length })}</li> : null}
        {images.length ? (
          <li>
            {t('images', { count: images.length, size: size(imageBytes(preview)) })}
            <span className='block text-foreground-muted'>{t('imagesLocal')}</span>
          </li>
        ) : null}
        {volumes.length ? <li>{t('volumes', { count: volumes.length })}</li> : null}
        {buildCache?.count ? <li>{t('buildCache', { size: size(buildCache.sizeBytes) })}</li> : null}
      </ul>
    </ConfirmMutationDialog>
  )
}
