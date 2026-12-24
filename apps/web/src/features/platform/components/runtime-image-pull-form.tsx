'use client'

import { useState } from 'react'
import { IconDownload } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { FormLoadingBoundary } from '@/components/ui/form-loading-boundary'
import { Input } from '@/components/ui/input'
import { MutationButton } from '@/components/ui/mutation-button'
import { Section } from '@/components/ui/section'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useSaveFeedback } from '@/hooks/use-save-feedback'
import { cn } from '@/lib/utils'
import { isLocalDockerHost, localDockerHostId } from '@/shared/model/platform/docker-host'
import { RuntimeImagePullNotice, RuntimeImagePullStatus } from './runtime-image-pull-notice'
import { useRuntimeImagePull } from './use-runtime-image-pull'
import type { DockerHostsRead } from '@/shared/contracts/platform'

type Registry = 'docker-hub' | 'custom'
type PullHost = DockerHostsRead['hosts'][number]

/** Where an image can be pulled. The chosen host stays, also while it is away, so a pull never moves by itself. */
const pullHosts = ({ hosts, unavailableHosts }: DockerHostsRead, chosen: PullHost | null) => {
  const host = chosen ?? hosts.find(({ id }) => isLocalDockerHost(id)) ?? { id: localDockerHostId, name: '' }
  const shown = hosts.filter(({ id }) => id === host.id || !unavailableHosts.some(away => away.id === id))
  return { host, hosts: shown.some(({ id }) => id === host.id) ? shown : [...shown, host] }
}

const noHosts: DockerHostsRead = { hosts: [], unavailableHosts: [] }

export const RuntimeImagePullForm = ({
  loading = false,
  grid = noHosts,
  onPulled
}: {
  loading?: boolean
  grid?: DockerHostsRead
  onPulled?: () => void
}) => {
  const t = useTranslations('platform.imagePull')
  const [chosenHost, setChosenHost] = useState<PullHost | null>(null)
  const { host, hosts } = pullHosts(grid, chosenHost)
  const [registry, setRegistry] = useState<Registry>('docker-hub')
  const [image, setImage] = useState('')
  const pullFeedback = useSaveFeedback(`${host.id}:${registry}:${image}`)
  const { start, failure, pending, status, stale, clearFailure } = useRuntimeImagePull(() => {
    setImage('')
    pullFeedback.confirmSaved(`${host.id}:${registry}:`)
    onPulled?.()
  })
  const imageError = failure?.fieldErrors?.image?.[0]
  const customRegistry = registry === 'custom'
  const disabled = loading || pending
  const showHosts = hosts.length > 1

  const pull = () => {
    if (disabled || !image.trim()) return
    pullFeedback.resetSaveFeedback()
    void start(registry, image, host.id)
  }

  const form = (
    <form
      aria-label={t('title')}
      className='grid gap-4'
      onSubmit={event => {
        event.preventDefault()
        pull()
      }}
    >
      {failure && !imageError ? <RuntimeImagePullNotice failure={failure} /> : null}
      <div
        className={cn(
          'grid gap-x-form-column gap-y-4',
          showHosts
            ? 'md:grid-cols-[minmax(10rem,1fr)_minmax(13rem,1fr)_minmax(0,3fr)]'
            : 'md:grid-cols-[minmax(13rem,1fr)_minmax(0,3fr)]'
        )}
      >
        {showHosts ? (
          <FormField
            label={t('host')}
            layout='vertical'
          >
            <Select
              value={host.id}
              disabled={disabled}
              onValueChange={value => {
                setChosenHost(hosts.find(({ id }) => id === value) ?? host)
                clearFailure()
              }}
            >
              <SelectTrigger className='w-full'>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {hosts.map(({ id, name }) => (
                  <SelectItem
                    key={id}
                    value={id}
                  >
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
        ) : null}
        <FormField
          label={t('registry')}
          layout='vertical'
        >
          <Select
            value={registry}
            disabled={disabled}
            onValueChange={value => {
              setRegistry(value)
              clearFailure()
            }}
          >
            <SelectTrigger className='w-full'>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value='docker-hub'>{t('dockerHub')}</SelectItem>
              <SelectItem value='custom'>{t('customRegistry')}</SelectItem>
            </SelectContent>
          </Select>
        </FormField>
        <FormField
          label={t('image')}
          layout='vertical'
          error={imageError}
          required
        >
          <Input
            value={image}
            placeholder={customRegistry ? t('customPlaceholder') : t('dockerHubPlaceholder')}
            autoCapitalize='none'
            autoComplete='off'
            spellCheck={false}
            maxLength={512}
            disabled={disabled}
            required
            onChange={event => {
              setImage(event.target.value)
              clearFailure()
            }}
          />
        </FormField>
      </div>
      <div className='relative justify-self-start'>
        <MutationButton
          className={loading ? 'invisible' : undefined}
          type='submit'
          disabled={loading || !image.trim()}
          pending={pending}
          pendingLabel={status}
          success={pullFeedback.saved}
          successLabel={t('pulled')}
        >
          <IconDownload className='size-4' />
          {t('submit')}
        </MutationButton>
        {loading ? <Skeleton className='absolute inset-0' /> : null}
      </div>
      <RuntimeImagePullStatus
        pending={pending}
        status={status}
        stale={stale}
      />
    </form>
  )

  return (
    <Section
      surface='panel'
      title={t('title')}
      description={t('description')}
    >
      {loading ? <FormLoadingBoundary>{form}</FormLoadingBoundary> : form}
    </Section>
  )
}
