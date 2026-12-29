import { hostColumn } from '@/shared/ui/data-grid/host-column'
import type { PlatformTranslator } from './platform-translator'
import type { OnDockerHost } from '@/shared/contracts/platform'

/** The agent of each row, for a list that covers more than one. */
export const createDockerHostColumn = <Row extends object>(t: PlatformTranslator) =>
  hostColumn<OnDockerHost<Row>>({
    label: t('hosts.column'),
    hostOf: ({ hostId, hostName }) => ({ hostId, name: hostName }),
    sortable: false
  })
