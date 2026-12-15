import { androidApplicationResourceLimits } from '@rebroid/core/android/redroid-runtime'
import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { NumberSliderField } from '@/components/ui/number-slider-field'
import { HostResourceTotal } from '@/shared/ui/platform/host-resource-total'
import { lifecycleFieldClassName } from './app-form-utils'
import type { ResourceLimitBounds } from '@/shared/contracts/system-resources'

const { memoryLimitMb, cpuLimitCpus } = androidApplicationResourceLimits

type AppResourceLimitFieldsProps = {
  values: {
    memoryLimitMb: string
    cpuLimitCpus: string
  }
  resourceLimits: ResourceLimitBounds | null
  modified?: Partial<Record<'memoryLimitMb' | 'cpuLimitCpus', boolean>>
  onChange: (patch: Partial<{ memoryLimitMb: string; cpuLimitCpus: string }>) => void
  memoryError?: string
  cpuError?: string
  disabled?: boolean
}

export const AppResourceLimitFields = ({
  values,
  modified,
  resourceLimits,
  onChange,
  memoryError,
  cpuError,
  disabled
}: AppResourceLimitFieldsProps) => {
  const t = useTranslations('applications.components.lifecycle')
  return (
    <>
      <FormField
        label={t('ramLimit')}
        resetAction={
          !disabled && values.memoryLimitMb.trim()
            ? { label: t('resetRamLimit'), onReset: () => onChange({ memoryLimitMb: '' }) }
            : undefined
        }
        modified={modified?.memoryLimitMb}
        error={memoryError}
        description={t('ramLimitDescription')}
        hint={
          <HostResourceTotal
            resource='ram'
            capacity={resourceLimits}
          />
        }
        hintPending={resourceLimits === null}
        layout='vertical'
        className={lifecycleFieldClassName}
        controlOwnsLoading
      >
        <NumberSliderField
          name='memoryLimitMb'
          disabled={disabled}
          layout='side-by-side'
          rangeLabel={t('adjustRamLimit')}
          boundsPending={resourceLimits === null}
          value={values.memoryLimitMb}
          min={memoryLimitMb.min}
          max={Math.min(memoryLimitMb.max, resourceLimits?.maxMemoryMb ?? memoryLimitMb.max)}
          inputSuffix='MB'
          suffix=' MB'
          placeholder={t('defaultPlaceholder')}
          allowEmpty
          clampOnBlur={false}
          onValueChange={value => onChange({ memoryLimitMb: value })}
        />
      </FormField>
      <FormField
        label={t('cpuLimit')}
        resetAction={
          !disabled && values.cpuLimitCpus.trim()
            ? { label: t('resetCpuLimit'), onReset: () => onChange({ cpuLimitCpus: '' }) }
            : undefined
        }
        modified={modified?.cpuLimitCpus}
        error={cpuError}
        description={t('cpuLimitDescription')}
        hint={
          <HostResourceTotal
            resource='cpu'
            capacity={resourceLimits}
          />
        }
        hintPending={resourceLimits === null}
        layout='vertical'
        className={lifecycleFieldClassName}
        controlOwnsLoading
      >
        <NumberSliderField
          name='cpuLimitCpus'
          disabled={disabled}
          layout='side-by-side'
          rangeLabel={t('adjustCpuLimit')}
          boundsPending={resourceLimits === null}
          value={values.cpuLimitCpus}
          min={cpuLimitCpus.min}
          max={Math.min(cpuLimitCpus.max, resourceLimits?.maxCpuCpus ?? cpuLimitCpus.max)}
          step={0.1}
          inputSuffix={t('coresSuffix')}
          suffix={` ${t('coresSuffix')}`}
          placeholder={t('defaultPlaceholder')}
          allowEmpty
          clampOnBlur={false}
          onValueChange={value => onChange({ cpuLimitCpus: value })}
        />
      </FormField>
    </>
  )
}
