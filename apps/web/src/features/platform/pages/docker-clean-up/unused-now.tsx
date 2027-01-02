'use client'

import type { ReactNode } from 'react'
import { cleanUpKinds, type CleanUpKind } from '@rebroid/core/contracts/docker-values'
import { IconHammer } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Disclosure, DisclosureChevron, DisclosureSummary } from '@/components/ui/disclosure'
import { Notice } from '@/components/ui/notice'
import { Skeleton } from '@/components/ui/skeleton'
import { focusRingClassName } from '@/components/ui/surface'
import { useMinuteClock } from '@/hooks/use-minute-clock'
import { useFormatters } from '@/lib/use-formatters'
import { cn } from '@/lib/utils'
import { resourceIcons } from '@/shared/navigation/resource-icons'
import { SettingsBlock, SettingsSection } from '@/shared/ui/settings/settings-layout'
import { imageBytes } from './clean-up-amounts'
import type { DockerCleanUpItem, DockerCleanUpPreview } from '@rebroid/core/contracts/docker-clean-up'

const icons = {
  containers: resourceIcons.container,
  networks: resourceIcons.network,
  images: resourceIcons.image,
  volumes: resourceIcons.volume,
  buildCache: IconHammer
}

const shortId = (id: string) => id.replace(/^sha256:/, '').slice(0, 12)

const ItemRow = ({ kind, item }: { kind: Exclude<CleanUpKind, 'buildCache'>; item: DockerCleanUpItem }) => {
  const t = useTranslations('platformCleanUp.unused')
  const { bytes, relativeTime } = useFormatters()
  const now = useMinuteClock()
  const unnamed = kind === 'volumes' || item.name === null
  return (
    <li className='flex min-w-0 items-baseline justify-between gap-4 py-1.5'>
      <span className='min-w-0'>
        <span className='text-sm wrap-anywhere'>{item.name === null ? t('unnamedImage') : null}</span>
        <span className={cn('wrap-anywhere', unnamed ? 'font-mono text-xs' : 'text-sm')}>
          {item.name === null ? ` ${shortId(item.id)}` : null}
          {item.name !== null && kind === 'volumes' ? shortId(item.name) : null}
          {item.name !== null && kind !== 'volumes' ? item.name : null}
        </span>
        {item.since !== null && now !== null && kind !== 'volumes' ? (
          <span className='block text-xs text-foreground-muted'>
            {t(`since.${kind}`, { when: relativeTime(item.since, now) ?? '' })}
          </span>
        ) : null}
      </span>
      {item.sizeBytes === null ? null : (
        <span className='shrink-0 text-sm text-foreground-muted tabular-nums'>
          {bytes(item.sizeBytes, { precision: 'compact' })}
        </span>
      )}
    </li>
  )
}

const KindSummary = ({ kind, amount, children }: { kind: CleanUpKind; amount: ReactNode; children?: ReactNode }) => {
  const t = useTranslations('platformCleanUp.kinds')
  const Icon = icons[kind]
  return (
    <>
      <Icon
        aria-hidden
        className='size-5 shrink-0 text-foreground-muted'
      />
      <span className='min-w-0 flex-1 text-sm font-medium touch:text-base/6'>{t(kind)}</span>
      <span className='shrink-0 text-sm text-foreground-muted tabular-nums'>{amount}</span>
      <span className='grid size-4 shrink-0 place-items-center'>{children}</span>
    </>
  )
}

const rowClassName = 'flex min-w-0 items-center gap-3'

const KindRow = ({ kind, preview }: { kind: CleanUpKind; preview: DockerCleanUpPreview | null }) => {
  const t = useTranslations('platformCleanUp')
  const { bytes, number } = useFormatters()
  const size = (value: number) => bytes(value, { precision: 'compact' })
  let amount: ReactNode = <Skeleton className='h-4 w-16' />
  if (preview && kind === 'buildCache') {
    const { count, sizeBytes } = preview.buildCache ?? { count: 0, sizeBytes: 0 }
    amount = count === 0 ? t('unused.none') : `${t('unused.cacheCount', { count })}, ${size(sizeBytes)}`
    if (!preview.buildCache) amount = t('unused.notAvailable')
  }
  const items = preview && kind !== 'buildCache' ? preview[kind] : []
  if (preview && kind !== 'buildCache') {
    amount = items.length === 0 ? t('unused.none') : number(items.length)
    if (kind === 'images' && items.length > 0)
      amount = `${number(items.length)}, ${t('unused.upTo', { size: size(imageBytes(preview)) })}`
  }
  if (items.length === 0 || kind === 'buildCache')
    return (
      <SettingsBlock className={rowClassName}>
        <KindSummary
          kind={kind}
          amount={amount}
        />
      </SettingsBlock>
    )
  return (
    <Disclosure>
      <DisclosureSummary
        className={cn(
          focusRingClassName,
          rowClassName,
          'cursor-pointer list-none px-6 py-4 hover:bg-foreground/4 max-sm:px-4 touch:py-5'
        )}
      >
        <KindSummary
          kind={kind}
          amount={amount}
        >
          <DisclosureChevron
            direction='right'
            className='size-4 text-foreground-muted'
          />
        </KindSummary>
      </DisclosureSummary>
      <ul
        aria-label={t(`kinds.${kind}`)}
        className='scrollbar-thin max-h-80 overflow-y-auto pr-6 pb-4 pl-14 max-sm:pr-4 max-sm:pl-12'
      >
        {items.map(item => (
          <ItemRow
            key={item.id}
            kind={kind}
            item={item}
          />
        ))}
      </ul>
    </Disclosure>
  )
}

/** What the saved settings would remove now, and the button that does it. */
export const UnusedNow = ({
  agent,
  included,
  preview,
  failed,
  dirty,
  saving,
  progress,
  onRetry,
  onCleanUp
}: {
  /** Chooses the agent whose unused things these are. */
  agent?: ReactNode
  included: ReadonlySet<CleanUpKind>
  /** Null while it loads. */
  preview: DockerCleanUpPreview | null
  failed: boolean
  /** Whether changes are not saved yet, which the list does not know of. */
  dirty: boolean
  saving: boolean
  /** How far the clean-up is, while it runs. */
  progress?: ReactNode
  onRetry: () => void
  onCleanUp: () => void
}) => {
  const t = useTranslations('platformCleanUp.unused')
  const kinds = cleanUpKinds.filter(kind => included.has(kind))
  const empty =
    preview !== null &&
    kinds.every(kind => (kind === 'buildCache' ? !preview.buildCache?.count : !preview[kind].length))
  const rows = failed ? (
    <SettingsBlock>
      <Notice
        tone='warning'
        title={t('loadFailed')}
        description={t('loadFailedHelp')}
        retry={{ onRetry, label: t('retry') }}
      />
    </SettingsBlock>
  ) : (
    kinds.map(kind => (
      <KindRow
        key={kind}
        kind={kind}
        preview={preview}
      />
    ))
  )
  // The list is out of date with the first thing that goes, so only the progress shows until it ends.
  let content: ReactNode = rows
  if (progress) content = <SettingsBlock>{progress}</SettingsBlock>
  else if (kinds.length === 0 || (empty && !failed))
    content = (
      <SettingsBlock className='text-sm text-foreground-muted'>
        {kinds.length === 0 ? t('noKinds') : t('nothing')}
      </SettingsBlock>
    )
  return (
    <SettingsSection
      title={t('title')}
      description={dirty ? t('dirty') : t('description')}
      actions={
        <Button
          variant='outline'
          disabled={preview === null || failed || empty || dirty || Boolean(progress) || saving}
          onClick={onCleanUp}
        >
          {t('cleanUp')}
        </Button>
      }
    >
      {agent}
      {content}
    </SettingsSection>
  )
}
