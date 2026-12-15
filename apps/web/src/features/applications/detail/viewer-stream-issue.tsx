import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { useFormatters } from '@/lib/use-formatters'
import { DetailFields, type DetailField } from '@/shared/ui/detail-fields'
import type { ViewerStreamStatus } from '@rebroid/core/android/viewer-stream'

export type ObservedStreamIssue = {
  surfaceId: string
  status: ViewerStreamStatus
  observedAt: number
}

export const ViewerStreamIssue = ({ issue, displayName }: { issue: ObservedStreamIssue; displayName?: string }) => {
  const t = useTranslations('applications.detail.streamIssue')
  const format = useFormatters()
  const { status, observedAt, surfaceId } = issue
  let transport = t('transportUnknown')
  if (status.transport === 'webrtc') transport = 'WebRTC'
  if (status.transport === 'websocket') transport = 'WebSocket'
  const fields: DetailField[] = [
    { label: t('transport'), value: transport },
    {
      label: t('display'),
      value: displayName ?? (surfaceId === 'main' ? t('mainDisplay') : t('virtualDisplay', { id: surfaceId }))
    },
    { label: t('observedAt'), value: format.dateTime(observedAt) },
    { label: t('stage'), value: (status.failureStage ?? status.code).replaceAll('-', ' ') }
  ]
  if (status.closeCode) fields.push({ label: t('closeCode'), value: status.closeCode })
  if (status.consumerAttemptId) {
    fields.push({
      label: t('attemptId'),
      value: status.consumerAttemptId,
      copyValue: status.consumerAttemptId,
      code: true
    })
  }
  return (
    <Notice
      title={t('title')}
      tone='warning'
      className='mb-4'
      description={<span className='wrap-anywhere'>{status.message}</span>}
    >
      <DetailFields
        layout='list'
        compact
        fields={fields}
      />
    </Notice>
  )
}
