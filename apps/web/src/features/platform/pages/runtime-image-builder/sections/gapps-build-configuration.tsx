import { IconExternalLink, IconTrash } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useFormatters } from '@/lib/use-formatters'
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
  const t = useTranslations('platformImageBuilder.gappsConfiguration')
  const formatters = useFormatters()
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
      title={t('title')}
      collapsible={Boolean(controller.activeJob)}
      summary={
        controller.activeJob ? (
          <span className='break-all'>{t('nextBuild', { image: controller.targetImage })}</span>
        ) : undefined
      }
      description={controller.activeJob ? undefined : t('description')}
      contentClassName='gap-6'
    >
      <FormField
        controlId='gapps-android-version'
        label={t('androidVersion')}
        layout='vertical'
      >
        <Select
          value={controller.androidVersion}
          disabled={disabled}
          onValueChange={controller.selectVersion}
        >
          <SelectTrigger className='w-full'>
            <SelectValue>
              {loading ? t('androidOption', { version: controller.androidVersion }) : undefined}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {controller.presets.map(({ androidVersion }) => (
              <SelectItem
                key={androidVersion}
                value={androidVersion}
              >
                {t('androidOption', { version: androidVersion })}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FormField>
      <FormField
        controlId='gapps-target-image'
        label={t('targetImage')}
        error={loading ? undefined : controller.targetImageError}
        description={t('targetImageDescription')}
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
          { label: t('baseImage'), value: controller.preset?.baseImage, code: true },
          {
            label: t('source'),
            value: controller.preset ? (
              <a
                className='inline-flex items-center gap-1 text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
                href={controller.preset.sourceLink}
                target='_blank'
                rel='noreferrer'
              >
                {t('sourceValue', {
                  name: controller.preset.workflow.sourceName,
                  branch: controller.preset.sourceBranch
                })}
                <IconExternalLink className='size-3.5' />
              </a>
            ) : (
              t('noPreset')
            )
          }
        ]}
      />
      {workflow?.components && (
        <Notice title={t('includedComponents')}>
          <p>{workflow.components}</p>
          <p>{t('componentsNote')}</p>
        </Notice>
      )}
      {workflow && (
        <details className='text-sm'>
          <summary className='cursor-pointer font-medium'>{t('buildSteps', { count: workflow.steps.length })}</summary>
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
          title={resources.canBuild ? t('hostReady') : t('requirementsNotMet')}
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
          { label: t('availableDisk'), value: formatters.gigabytes(resources.diskAvailableBytes) },
          { label: t('availableMemory'), value: formatters.gigabytes(resources.memoryAvailableBytes) },
          { label: t('cpus'), value: formatters.number(resources.cpuCount) }
        ]}
      />
      <Section
        surface='plain'
        title={t('cacheTitle')}
        description={t('cacheDescription')}
        collapsible
      >
        <div className='flex flex-wrap items-center justify-between gap-4'>
          <p className='max-w-sm text-sm text-foreground-muted'>
            {t('cacheClearDescription', { version: controller.androidVersion })}
          </p>
          <MutationButton
            type='button'
            variant='secondary'
            pending={controller.isClearing}
            pendingLabel={t('clearing')}
            disabled={disabled}
            onClick={() => void controller.clearCache()}
          >
            <IconTrash className='size-4' /> {t('clearCache')}
          </MutationButton>
        </div>
      </Section>
    </PlatformResourceSection>
  )
}
