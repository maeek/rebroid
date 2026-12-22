'use client'

import { useState } from 'react'
import { externalDeviceTrustDurations, type ExternalDeviceTrustDuration } from '@rebroid/core/android/android-device'
import { IconDevices } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { MutationSwitch } from '@/components/ui/mutation-switch'
import { Notice } from '@/components/ui/notice'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useFailureText } from '@/hooks/use-failure-text'
import { updateExternalDeviceTrustPolicyAction } from '@/server/orchestrator/external-devices/broker-actions'
import { ActionResultError } from '@/shared/actions/action-result'
import { SettingsBlock, SettingsField, SettingsSection } from '@/shared/ui/settings/settings-layout'
import { RememberedDevicesGrid } from './remembered-devices-grid'
import type { ExternalDevice, ExternalDeviceTrustPolicy } from '@/shared/contracts/external-device'

const noExpiry = 'never'
const noDevices: ExternalDevice[] = []

export const RememberedDevicesSection = ({
  initialPolicy,
  devices,
  owners = [],
  loading = false
}: {
  initialPolicy?: ExternalDeviceTrustPolicy
  /** Remembered devices of every account; `null` when they could not be listed. */
  devices?: ExternalDevice[] | null
  owners?: Array<{ id: string; name: string }>
  loading?: boolean
}) => {
  const t = useTranslations('settingsCasting.rememberedPolicy')
  const tCasting = useTranslations('settingsCasting')
  const failureText = useFailureText()
  const durationLabel = (days: ExternalDeviceTrustDuration) => (days === 365 ? t('oneYear') : t('duration', { days }))
  const [policy, setPolicy] = useState(initialPolicy)
  const [pending, setPending] = useState<'enabled' | 'days'>()
  const [saved, setSaved] = useState<'enabled' | 'days'>()
  const [confirmingOff, setConfirmingOff] = useState(false)
  const [error, setError] = useState('')

  const save = async (next: ExternalDeviceTrustPolicy, field: 'enabled' | 'days') => {
    if (pending) return
    setPending(field)
    setSaved(undefined)
    setError('')
    try {
      const result = await updateExternalDeviceTrustPolicyAction(next)
      if (!result.ok) {
        const failure = failureText.describe(new ActionResultError(result.error))
        setError(
          tCasting('failureWithReference', {
            message: failure.detail ?? failure.title ?? '',
            requestId: result.requestId
          })
        )
        return
      }
      setPolicy(result.data)
      setSaved(field)
      setConfirmingOff(false)
    } catch {
      setError(t('saveFailed'))
    } finally {
      setPending(undefined)
    }
  }

  return (
    <>
      <SettingsSection
        icon={<IconDevices />}
        title={t('title')}
        description={t('description')}
      >
        {policy ? (
          <>
            <SettingsField
              label={t('allowLabel')}
              description={t('allowDescription')}
            >
              <MutationSwitch
                feedback='before'
                checked={policy.enabled}
                pending={pending === 'enabled'}
                success={saved === 'enabled'}
                onCheckedChange={checked => {
                  if (checked) void save({ ...policy, enabled: true }, 'enabled')
                  else setConfirmingOff(true)
                }}
              />
            </SettingsField>
            <SettingsField
              label={t('durationLabel')}
              description={t('durationDescription')}
            >
              <Select
                value={policy.days === null ? noExpiry : String(policy.days)}
                disabled={!policy.enabled || Boolean(pending)}
                onValueChange={value =>
                  void save(
                    {
                      ...policy,
                      days: value === noExpiry ? null : (Number(value) as ExternalDeviceTrustDuration)
                    },
                    'days'
                  )
                }
              >
                <SelectTrigger className='w-44'>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {externalDeviceTrustDurations.map(days => (
                    <SelectItem
                      key={days}
                      value={String(days)}
                    >
                      {durationLabel(days)}
                    </SelectItem>
                  ))}
                  <SelectItem value={noExpiry}>{t('untilForgotten')}</SelectItem>
                </SelectContent>
              </Select>
            </SettingsField>
            {error && !confirmingOff ? (
              <SettingsBlock>
                <Notice
                  tone='danger'
                  live='assertive'
                  title={t('notSaved')}
                  description={error}
                />
              </SettingsBlock>
            ) : null}
          </>
        ) : (
          <SettingsBlock>
            <Skeleton className='h-20 w-full rounded-control' />
          </SettingsBlock>
        )}
      </SettingsSection>
      <ConfirmMutationDialog
        title={t('turnOffTitle')}
        description={t('turnOffDescription')}
        confirmLabel={t('turnOff')}
        pendingLabel={t('turningOff')}
        pending={pending === 'enabled'}
        open={confirmingOff}
        error={error}
        onOpenChange={open => {
          setConfirmingOff(open)
          if (!open) setError('')
        }}
        onConfirm={() => {
          if (policy) void save({ ...policy, enabled: false }, 'enabled')
        }}
      />
      <RememberedDevicesGrid
        // Turning the policy off forgets every remembered device.
        devices={policy?.enabled === false && devices ? noDevices : devices}
        owners={owners}
        loading={loading || !policy}
      />
    </>
  )
}
