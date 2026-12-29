import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { containerWorkspaceHref } from '@/shared/model/machines/container-workspace'
import { pagePath } from '@/shared/navigation/path'
import type { EgressRoutedDevice } from '@/shared/contracts/egress-gateways'

/** Where what uses an egress gateway can be taken off it. */
export const egressUserHref = ({ id, kind }: EgressRoutedDevice) => {
  if (kind === 'container') return containerWorkspaceHref(id)
  return kind === 'workspace' ? pagePath('/admin/workspaces/templates/[id]', { id }) : appResourceHref(id, 'network')
}
