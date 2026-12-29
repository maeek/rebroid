'use client'

import { restartPolicyNames } from '@rebroid/core/contracts/docker-values'
import { useTranslations } from 'next-intl'
import { NumberInput, numberInputWidthClassName } from '@/components/ui/number-input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { useFormatters } from '@/lib/use-formatters'
import { SettingsField, SettingsSection } from '@/shared/ui/settings/settings-layout'
import { cpuLimit, maxRetries, memoryLimitMib, type LimitsDraft, type RestartDraft } from './container-draft'
import { choicesWith, type ContainerForm } from './container-form'
import { useRestartPolicyName } from './use-setting-names'

export const LimitsSection = ({ form }: { form: ContainerForm }) => {
  const t = useTranslations('platformContainerEdit')
  const formatters = useFormatters()
  const policyName = useRestartPolicyName()
  const { values, draft, problems, update } = form
  const { limits, restart } = draft
  const { host } = values
  const setLimits = (patch: Partial<LimitsDraft>) => update({ limits: { ...limits, ...patch } })
  const setRestart = (patch: Partial<RestartDraft>) => update({ restart: { ...restart, ...patch } })
  const amounts = { min: cpuLimit.min, max: host.cpus ?? cpuLimit.max }
  return (
    <SettingsSection title={t('limits.title')}>
      <SettingsField
        label={t('limits.limitMemory')}
        description={
          host.memoryBytes === null
            ? undefined
            : t('limits.hostMemory', { memory: formatters.memorySize(host.memoryBytes) })
        }
      >
        <Switch
          checked={limits.hasMemory}
          onCheckedChange={hasMemory => setLimits({ hasMemory })}
        />
      </SettingsField>
      {limits.hasMemory ? (
        <SettingsField
          label={t('limits.memory')}
          error={problems.memoryMib ? t(`problems.${problems.memoryMib}`, { min: memoryLimitMib.min }) : undefined}
        >
          <NumberInput
            unit='MiB'
            step='any'
            buttonStep={256}
            min={memoryLimitMib.min}
            value={limits.memoryMib}
            onChange={event => setLimits({ memoryMib: event.target.value })}
          />
        </SettingsField>
      ) : null}
      <SettingsField
        label={t('limits.limitCpus')}
        description={host.cpus === null ? undefined : t('limits.hostCpus', { count: host.cpus })}
      >
        <Switch
          checked={limits.hasCpus}
          onCheckedChange={hasCpus => setLimits({ hasCpus })}
        />
      </SettingsField>
      {limits.hasCpus ? (
        <SettingsField
          label={t('limits.cpus')}
          error={problems.cpus ? t(`problems.${problems.cpus}`, amounts) : undefined}
        >
          <NumberInput
            step='any'
            buttonStep={0.5}
            buttonMin={0.5}
            min={amounts.min}
            max={amounts.max}
            value={limits.cpus}
            onChange={event => setLimits({ cpus: event.target.value })}
          />
        </SettingsField>
      ) : null}
      <SettingsField
        label={t('limits.policy')}
        description={t('limits.policyHint')}
      >
        <Select
          value={restart.policy}
          onValueChange={policy => setRestart({ policy })}
        >
          <SelectTrigger className={numberInputWidthClassName}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {choicesWith(restartPolicyNames, restart.policy).map(policy => (
              <SelectItem
                key={policy}
                value={policy}
              >
                {policyName(policy)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SettingsField>
      {restart.policy === 'on-failure' ? (
        <SettingsField label={t('limits.limitRetries')}>
          <Switch
            checked={restart.hasRetries}
            onCheckedChange={hasRetries => setRestart({ hasRetries })}
          />
        </SettingsField>
      ) : null}
      {restart.policy === 'on-failure' && restart.hasRetries ? (
        <SettingsField
          label={t('limits.retries')}
          error={problems.retries ? t(`problems.${problems.retries}`) : undefined}
        >
          <NumberInput
            step={1}
            min={1}
            max={maxRetries}
            value={restart.retries}
            onChange={event => setRestart({ retries: event.target.value })}
          />
        </SettingsField>
      ) : null}
    </SettingsSection>
  )
}
