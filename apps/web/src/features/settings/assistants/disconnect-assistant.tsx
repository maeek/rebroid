import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { useAction } from '@/hooks/use-action'
import { toast } from '@/hooks/use-toast'
import { disconnectAssistantAction } from '@/server/users/actions/assistant-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'

/** Asks before the token of an assistant stops working. Open while there is an assistant to ask about. */
export const DisconnectAssistant = ({
  assistant,
  onDisconnected,
  onClose
}: {
  assistant: { id: string; name: string } | null
  onDisconnected: () => void
  onClose: () => void
}) => {
  const t = useTranslations('settingsAssistants.disconnect')
  const { run, pending, failure, clearFailure } = useAction()
  const disconnect = ({ id, name }: { id: string; name: string }) =>
    run(async () => {
      unwrapActionResult(await disconnectAssistantAction(id))
      toast({ title: t('done', { name }), variant: 'success' })
      onDisconnected()
      onClose()
    })
  return (
    <ConfirmMutationDialog
      open={assistant !== null}
      title={t('title', { name: assistant?.name ?? '' })}
      description={t('description')}
      confirmLabel={t('confirm')}
      pendingLabel={t('pending')}
      pending={pending}
      error={failure?.message}
      onConfirm={() => {
        if (assistant) void disconnect(assistant)
      }}
      onClosed={clearFailure}
      onOpenChange={open => {
        if (!open) onClose()
      }}
    />
  )
}
