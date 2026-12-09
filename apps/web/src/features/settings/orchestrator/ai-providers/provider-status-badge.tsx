import { DataGridStatus } from '@/shared/ui/data-grid/data-grid-cells'

export const ProviderStatusBadge = ({ enabled }: { enabled: boolean }) => (
  <DataGridStatus tone={enabled ? 'success' : 'neutral'}>{enabled ? 'Enabled' : 'Disabled'}</DataGridStatus>
)
