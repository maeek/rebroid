import { IconExternalLink, IconTrash } from '@tabler/icons-react'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { formatGigabytes } from '@/lib/format-bytes'
import { DetailFields } from '@/shared/ui/detail-fields'
import { PlatformResourceSection } from '@/shared/ui/platform/platform-resource-section'
import type { GappsBuildController } from '../hooks/use-gapps-build-controller'
import type { GappsBuildPresetsResponse } from '@/shared/contracts/platform'

type GappsConfigurationState = Pick<
  GappsBuildController,
  | 'activeJob'
  | 'preset'
  | 'presets'
  | 'androidVersion'
  | 'selectVersion'
  | 'targetImage'
  | 'targetImageError'
  | 'setTargetImage'
  | 'isRunning'
  | 'isStarting'
  | 'isCancelling'
  | 'isClearing'
  | 'clearCache'
>

export const GappsBuildConfiguration = ({
  controller,
  resources,
  loading = false
}: {
  controller: GappsConfigurationState
  resources: GappsBuildPresetsResponse['resources']
  loading?: boolean
}) => {
  const workflow = controller.preset?.workflow
  const disabled =
    loading ||
    !controller.preset ||
    controller.isRunning ||
    controller.isStarting ||
    controller.isCancelling ||
    controller.isClearing
  return (
    <PlatformResourceSection
      surface='plain'
      title='Image configuration'
      collapsible={Boolean(controller.activeJob)}
      summary={
        controller.activeJob ? <span className='break-all'>Next build · {controller.targetImage}</span> : undefined
      }
      description={controller.activeJob ? undefined : 'Choose the Android base and name the image to create.'}
      contentClassName='gap-6'
    >
      <FormField
        controlId='gapps-android-version'
        label='Android version'
        layout='vertical'
      >
        <Select
          value={controller.androidVersion}
          disabled={disabled}
          onValueChange={controller.selectVersion}
        >
          <SelectTrigger className='w-full'>
            <SelectValue>{loading ? `Android ${controller.androidVersion}` : undefined}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {controller.presets.map(({ androidVersion }) => (
              <SelectItem
                key={androidVersion}
                value={androidVersion}
              >
                Android {androidVersion}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FormField>
      <FormField
        controlId='gapps-target-image'
        label='Target image'
        error={loading ? undefined : controller.targetImageError}
        description='Local image name and tag used after the build completes.'
        layout='vertical'
      >
        {loading ? (
          <Skeleton className='h-9 w-full' />
        ) : (
          <Input
            value={controller.targetImage}
            disabled={disabled}
            onChange={event => controller.setTargetImage(event.target.value)}
          />
        )}
      </FormField>
      <DetailFields
        loading={loading}
        fields={[
          { label: 'Base image', value: controller.preset?.baseImage, code: true },
          {
            label: 'Google apps source',
            value: controller.preset ? (
              <a
                className='inline-flex items-center gap-1 text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
                href={controller.preset.sourceLink}
                target='_blank'
                rel='noreferrer'
              >
                {controller.preset.workflow.sourceName} · {controller.preset.sourceBranch}
                <IconExternalLink className='size-3.5' />
              </a>
            ) : (
              'No preset available'
            )
          }
        ]}
      />
      {workflow?.components && (
        <Notice title='Included components'>
          <p>{workflow.components}</p>
          <p>
            Your host downloads and verifies these files during the build. Google sign-in and device certification are
            not guaranteed.
          </p>
        </Notice>
      )}
      {workflow && (
        <details className='text-sm'>
          <summary className='cursor-pointer font-medium'>Build steps ({workflow.steps.length})</summary>
          <ol className='mt-2 list-decimal space-y-1 pl-5 text-foreground-muted'>
            {workflow.steps.map(step => (
              <li key={step.id}>{step.label}</li>
            ))}
          </ol>
        </details>
      )}
      {loading ? (
        <Skeleton className='h-[4.5rem] w-full' />
      ) : (
        <Notice
          tone={resources.canBuild ? 'success' : 'warning'}
          title={resources.canBuild ? 'Host ready to build' : 'Build requirements not met'}
        >
          <ul className='grid gap-1 text-sm text-foreground-muted'>
            {resources.messages.map(message => (
              <li key={message}>{message}</li>
            ))}
          </ul>
        </Notice>
      )}
      <DetailFields
        loading={loading}
        fields={[
          { label: 'Available disk', value: formatGigabytes(resources.diskAvailableBytes) },
          { label: 'Available memory', value: formatGigabytes(resources.memoryAvailableBytes) },
          { label: 'CPUs', value: resources.cpuCount }
        ]}
      />
      <Section
        surface='plain'
        title='Package cache'
        description='Reuse verified packages to speed up later builds.'
        collapsible
      >
        <div className='flex flex-wrap items-center justify-between gap-4'>
          <p className='max-w-sm text-sm text-foreground-muted'>
            Clear the verified Android {controller.androidVersion} packages. They will be rebuilt when needed.
          </p>
          <MutationButton
            type='button'
            variant='secondary'
            pending={controller.isClearing}
            pendingLabel='Clearing…'
            disabled={disabled}
            onClick={() => void controller.clearCache()}
          >
            <IconTrash className='size-4' /> Clear cache
          </MutationButton>
        </div>
      </Section>
    </PlatformResourceSection>
  )
}
