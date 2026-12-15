import { useRef, useState } from 'react'
import { IconRestore } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { MutationButton } from '@/components/ui/mutation-button'
import { Skeleton } from '@/components/ui/skeleton'
import { OverflowText } from '@/shared/ui/overflow-text'
import { ServiceConnectionLinks } from '@/shared/ui/platform/service-connection-links'
import { serviceContainerField } from '@/shared/ui/platform/service-container-field'
import { ServiceSummarySection } from '@/shared/ui/platform/service-summary-section'
import { SettingsItem } from '@/shared/ui/settings/settings-layout'
import { castingDetailKeys, formatHealthDetail, type CastingDetailKey } from './casting-sidecar-utils'
import type { ServiceHealth } from '@/shared/contracts/diagnostics'

const connectionKeys: CastingDetailKey[] = ['containerName', 'image', 'port', 'publishedHostPort']
const copyableKeys = new Set(['containerName', 'image', 'containerId'])

export const CastingSidecarServiceSection = ({
  loading = false,
  health,
  containerId,
  busy,
  activeSessionCount,
  onRestart
}: {
  loading?: boolean
  health: ServiceHealth
  containerId?: string
  busy: string | null
  activeSessionCount: number | null
  onRestart: () => Promise<void>
}) => {
  const t = useTranslations('settingsCasting.service')
  const [confirming, setConfirming] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const details = health.details ?? {}
  const missing = health.status === 'offline' && typeof details.autoStart === 'boolean'
  const unavailable = missing && details.autoStart === false
  const stopped = !health.ok && (details.containerStatus === 'exited' || details.containerStatus === 'created')
  let label = t('restart')
  let shortLabel = t('restartShort')
  let pendingLabel = t('restarting')
  if (missing) {
    label = t('create')
    shortLabel = t('createShort')
    pendingLabel = t('creating')
  } else if (stopped) {
    label = t('start')
    shortLabel = t('startShort')
    pendingLabel = t('starting')
  }
  let impact = t('impactUnknown')
  if (missing) {
    impact = unavailable ? t('impactAutostartOff') : t('impactMissing')
  } else if (stopped) {
    impact = t('impactStopped')
  } else if (activeSessionCount === 0) {
    impact = t('impactNoSessions')
  } else if (activeSessionCount !== null) {
    impact = t('impactSessions', { count: activeSessionCount })
  }
  const restart = async () => {
    await onRestart()
    setConfirming(false)
  }
  const containerName = typeof details.containerName === 'string' ? details.containerName : undefined
  const diagnosticKeys = castingDetailKeys.filter(key => !connectionKeys.includes(key) && key in details)
  const fields = [...connectionKeys, ...diagnosticKeys].map(key => {
    if (key === 'containerName' && containerId && containerName) {
      return serviceContainerField({ id: containerId, name: containerName }, t('details.containerName'))
    }

    const value = details[key]
    const code = copyableKeys.has(key)
    const text =
      key === 'publishedHostPort' && value === null
        ? t('notPublished')
        : formatHealthDetail(value, { none: t('none'), yes: t('yes'), no: t('no') })
    return {
      label: t(`details.${key}`),
      value: key === 'publishedHostPort' && text ? <OverflowText value={text} /> : text,
      code,
      copyValue: code && typeof value === 'string' ? value : undefined
    }
  })

  return (
    <>
      <ServiceSummarySection
        title={t('title')}
        description={t('description')}
        facts={fields}
        loading={loading}
        headerActions={
          loading ? undefined : (
            <ServiceConnectionLinks
              containerId={containerId}
              showContainerLink={!containerName}
            />
          )
        }
      >
        <SettingsItem
          title={label}
          description={loading ? <Skeleton className='h-3 w-56' /> : impact}
        >
          <MutationButton
            ref={triggerRef}
            type='button'
            variant='outline'
            aria-label={busy === 'restart' ? pendingLabel : label}
            pending={busy === 'restart'}
            pendingLabel={pendingLabel}
            disabled={loading || unavailable || (busy !== null && busy !== 'restart')}
            onClick={() => {
              if (activeSessionCount === 0) void restart()
              else setConfirming(true)
            }}
          >
            <IconRestore className='size-4' />
            {shortLabel}
          </MutationButton>
        </SettingsItem>
      </ServiceSummarySection>
      <ConfirmMutationDialog
        open={confirming}
        onOpenChange={setConfirming}
        finalFocus={triggerRef}
        tone='warning'
        title={t('confirmTitle', { action: label })}
        description={impact}
        confirmLabel={label}
        confirmDisabled={unavailable || loading || (busy !== null && busy !== 'restart')}
        pending={busy === 'restart'}
        pendingLabel={pendingLabel}
        onConfirm={() => void restart()}
      />
    </>
  )
}
