'use client'

import { useRef, useState, type RefObject } from 'react'
import { useTranslations } from 'next-intl'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useAction } from '@/hooks/use-action'
import { ActionResultError } from '@/shared/actions/action-result'
import { isLocalDockerHost, localDockerHostId } from '@/shared/model/platform/docker-host'
import type { RuntimeImagePulls } from './use-runtime-image-pull'
import type { DockerHostsRead } from '@/shared/contracts/platform'

type Registry = 'docker-hub' | 'custom'
type PullHost = DockerHostsRead['hosts'][number]

/** Where an image can be pulled. The chosen host stays, also while it is away, so a pull never moves by itself. */
const pullHosts = ({ hosts, unavailableHosts }: DockerHostsRead, chosen: PullHost | null) => {
  const host = chosen ?? hosts.find(({ id }) => isLocalDockerHost(id)) ?? { id: localDockerHostId, name: '' }
  const shown = hosts.filter(({ id }) => id === host.id || !unavailableHosts.some(away => away.id === id))
  return { host, hosts: shown.some(({ id }) => id === host.id) ? shown : [...shown, host] }
}

const PullForm = ({
  grid,
  onPull,
  onStarted,
  imageRef
}: {
  grid: DockerHostsRead
  onPull: RuntimeImagePulls['request']
  onStarted: () => void
  imageRef: RefObject<HTMLInputElement | null>
}) => {
  const t = useTranslations('platform.imagePull')
  const { run, pending, failure, clearFailure } = useAction()
  const [chosenHost, setChosenHost] = useState<PullHost | null>(null)
  const { host, hosts } = pullHosts(grid, chosenHost)
  const [registry, setRegistry] = useState<Registry>('docker-hub')
  const [image, setImage] = useState('')
  const imageError = failure?.details?.fieldErrors?.image?.[0]

  return (
    <DialogForm
      submitLabel={t('submit')}
      pendingLabel={t('phase.submitting')}
      pending={pending}
      submitDisabled={!image.trim()}
      failure={imageError ? null : failure}
      failed={failure !== null}
      failureTitle={t('failedTitle')}
      onSubmit={() =>
        void run(async () => {
          const refused = await onPull({ registry, image: image.trim(), hostId: host.id })
          if (refused) throw new ActionResultError(refused)
          onStarted()
        })
      }
    >
      {hosts.length > 1 ? (
        <FormField
          label={t('host')}
          layout='vertical'
        >
          <Select
            value={host.id}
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
          ref={imageRef}
          value={image}
          placeholder={t(registry === 'custom' ? 'customPlaceholder' : 'dockerHubPlaceholder')}
          autoCapitalize='none'
          autoComplete='off'
          spellCheck={false}
          maxLength={512}
          required
          onChange={event => {
            setImage(event.target.value)
            clearFailure()
          }}
        />
      </FormField>
    </DialogForm>
  )
}

/** Asks for an image and closes once its pull has begun. The page follows the pull. */
export const RuntimeImagePullDialog = ({
  open,
  grid,
  onOpenChange,
  onPull
}: {
  open: boolean
  grid: DockerHostsRead
  onOpenChange: (open: boolean) => void
  onPull: RuntimeImagePulls['request']
}) => {
  const t = useTranslations('platform.imagePull')
  const imageRef = useRef<HTMLInputElement>(null)
  return (
    <FormDialog
      open={open}
      size='md'
      title={t('title')}
      description={t('description')}
      initialFocus={imageRef}
      onOpenChange={onOpenChange}
    >
      <PullForm
        grid={grid}
        imageRef={imageRef}
        onPull={onPull}
        onStarted={() => onOpenChange(false)}
      />
    </FormDialog>
  )
}
