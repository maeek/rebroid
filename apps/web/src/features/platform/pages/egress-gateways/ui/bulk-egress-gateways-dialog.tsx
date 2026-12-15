'use client'

import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { bulkConfirmationText, type EgressGatewayBulkConfirmation } from '../egress-gateway-bulk-actions'

/** Confirms Delete or Rebuild for the selected gateways it applies to, and says how many it leaves alone. */
export const BulkEgressGatewaysDialog = ({
  confirmation,
  open,
  pending,
  onConfirm,
  onCancel,
  onClosed
}: {
  confirmation: EgressGatewayBulkConfirmation | null
  open: boolean
  pending: boolean
  onConfirm: () => void
  onCancel: () => void
  onClosed: () => void
}) => {
  const t = useTranslations('platformEgressGateways')
  if (!confirmation) return null
  const text = bulkConfirmationText(t, confirmation)
  return (
    <ConfirmMutationDialog
      open={open}
      tone={confirmation.kind === 'delete' ? 'danger' : 'warning'}
      title={text.title}
      description={text.description}
      confirmLabel={text.confirmLabel}
      pending={pending}
      pendingLabel={text.pendingLabel}
      onConfirm={onConfirm}
      onOpenChange={next => {
        if (!next) onCancel()
      }}
      onClosed={onClosed}
    >
      {confirmation.gateways.length > 1 ? (
        <ul
          aria-label={text.listLabel}
          className='scrollbar-thin grid max-h-48 gap-1 overflow-y-auto rounded-control border border-surface-border/60 p-2 text-sm'
        >
          {confirmation.gateways.map(gateway => (
            <li
              key={gateway.id}
              className='flex min-w-0 items-center justify-between gap-3 px-1'
            >
              <span className='truncate'>{gateway.name}</span>
              <span className='shrink-0 truncate font-mono text-xs text-foreground-muted'>{gateway.containerName}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </ConfirmMutationDialog>
  )
}
