import type { WorkflowConnection } from '@/shared/contracts/automation'
import type { ExternalDevice } from '@/shared/contracts/external-device'
import type { useTranslations } from 'next-intl'

/** How a workflow reaches an external device: its verified connection, or by connecting it. */
export const workflowConnection = ({
  connection,
  unattendedConnect
}: Pick<ExternalDevice, 'connection' | 'unattendedConnect'>): WorkflowConnection => ({
  verified: connection.state === 'ready',
  ...(unattendedConnect && { connectsForWorkflows: true })
})

export const workflowConnectionText = (
  t: ReturnType<typeof useTranslations<'automationTriggers.options'>>,
  { verified, connectsForWorkflows }: WorkflowConnection
) => {
  if (verified) return t('verifiedConnection')
  return connectsForWorkflows ? t('workflowsConnect') : t('requiresVerification')
}
