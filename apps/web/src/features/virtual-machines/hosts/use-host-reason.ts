import { useTranslations } from 'next-intl'
import type { VirtualMachineHost } from '@/shared/contracts/virtual-machines'

/** Why the host is in its state, in the active language; the orchestrator's text for a code the page does not know. */
export const useHostReason = (host: VirtualMachineHost) => {
  const t = useTranslations('virtualMachines.hostReason')
  const { reason } = host.state
  if (!reason) return undefined
  const code = reason.code as 'unknown'
  return t.has(code) ? t(code) : reason.message
}
