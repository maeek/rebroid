import { useRef, useState } from 'react'
import { IconRestore } from '@tabler/icons-react'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { MutationButton } from '@/components/ui/mutation-button'
import { Section } from '@/components/ui/section'
import { DetailFields } from '@/shared/ui/detail-fields'
import { OverflowText } from '@/shared/ui/overflow-text'
import { ServiceConnectionLinks } from '@/shared/ui/platform/service-connection-links'
import { serviceContainerField } from '@/shared/ui/platform/service-container-field'
import { castingDetailLabels, formatHealthDetail } from './casting-sidecar-utils'
import type { ServiceHealth } from '@/shared/contracts/diagnostics'

const connectionKeys = ['containerName', 'image', 'port', 'publishedHostPort']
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
  const [confirming, setConfirming] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const details = health.details ?? {}
  const missing = health.status === 'offline' && typeof details.autoStart === 'boolean'
  const unavailable = missing && details.autoStart === false
  const stopped = !health.ok && (details.containerStatus === 'exited' || details.containerStatus === 'created')
  let label = 'Restart display service'
  let pendingLabel = 'Restarting…'
  if (missing) {
    label = 'Create display service'
    pendingLabel = 'Creating…'
  } else if (stopped) {
    label = 'Start display service'
    pendingLabel = 'Starting…'
  }
  let impact = 'The active viewer count is unavailable. Restarting disconnects any connected viewers.'
  if (missing) {
    impact = unavailable
      ? 'Enable display service autostart in your deployment configuration to create the service.'
      : 'The service container is missing. Create it to make managed devices available in the viewer.'
  } else if (stopped) {
    impact = 'The display service is stopped. Start it so viewers can connect to managed devices.'
  } else if (activeSessionCount === 0) {
    impact = 'No active viewer sessions were reported.'
  } else if (activeSessionCount !== null) {
    impact = `Restarting disconnects ${activeSessionCount} active viewer session${activeSessionCount === 1 ? '' : 's'}.`
  }
  const restart = async () => {
    await onRestart()
    setConfirming(false)
  }
  const containerName = typeof details.containerName === 'string' ? details.containerName : undefined
  const diagnosticKeys = Object.keys(castingDetailLabels).filter(key => !connectionKeys.includes(key) && key in details)
  const fields = [...connectionKeys, ...diagnosticKeys].map(key => {
    if (key === 'containerName' && containerId && containerName) {
      return serviceContainerField({ id: containerId, name: containerName })
    }

    const value = details[key]
    const code = copyableKeys.has(key)
    const text = key === 'publishedHostPort' && value === null ? 'Not published' : formatHealthDetail(value)
    return {
      label: castingDetailLabels[key],
      value: key === 'publishedHostPort' && text ? <OverflowText value={text} /> : text,
      code,
      copyValue: code && typeof value === 'string' ? value : undefined
    }
  })

  return (
    <Section
      surface='panel'
      title='Managed display connection'
      description='Managed by your deployment configuration.'
      contentClassName='gap-6'
    >
      <DetailFields
        fields={fields}
        loading={loading}
      />
      <div className='grid justify-items-start gap-3'>
        {!loading && <p className='text-sm text-foreground-muted'>{impact}</p>}
        <MutationButton
          ref={triggerRef}
          type='button'
          variant='outline'
          pending={busy === 'restart'}
          pendingLabel={pendingLabel}
          disabled={loading || unavailable || (busy !== null && busy !== 'restart')}
          onClick={() => {
            if (activeSessionCount === 0) void restart()
            else setConfirming(true)
          }}
        >
          <IconRestore className='size-4' />
          {label}
        </MutationButton>
        {!loading ? (
          <ServiceConnectionLinks
            containerId={containerId}
            showContainerLink={!containerName}
          />
        ) : null}
      </div>
      <ConfirmMutationDialog
        open={confirming}
        onOpenChange={setConfirming}
        finalFocus={triggerRef}
        tone='warning'
        title={label + '?'}
        description={impact}
        confirmLabel={label}
        confirmDisabled={unavailable || loading || (busy !== null && busy !== 'restart')}
        pending={busy === 'restart'}
        pendingLabel={pendingLabel}
        onConfirm={() => void restart()}
      />
    </Section>
  )
}
