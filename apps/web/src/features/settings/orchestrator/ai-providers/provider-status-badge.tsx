import { useTranslations } from 'next-intl'
import { DataGridStatus } from '@/shared/ui/data-grid/data-grid-cells'

export const ProviderStatusBadge = ({ enabled }: { enabled: boolean }) => {
  const t = useTranslations('settingsOrchestrator.ai.status')
  return (
    <DataGridStatus tone={enabled ? 'success' : 'neutral'}>{enabled ? t('enabled') : t('disabled')}</DataGridStatus>
  )
}
