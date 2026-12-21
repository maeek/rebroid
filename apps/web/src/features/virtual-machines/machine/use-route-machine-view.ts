'use client'

import { usePathname, useSearchParams } from 'next/navigation'
import { virtualMachineQueryView, type VirtualMachineView } from '@/shared/model/machines/virtual-machine-links'

const subpageViews = ['console', 'xml', 'devices'] as const satisfies readonly VirtualMachineView[]

/**
 * The section the address names, for a machine frame that stays mounted while its sections change: a subpage's last
 * path segment, or the overview route's `?view=`. A section the account cannot open counts as the overview.
 */
export const useRouteMachineView = (views: readonly VirtualMachineView[]): VirtualMachineView => {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const last = pathname.split('/').at(-1)
  const view =
    subpageViews.find(item => item === last) ?? virtualMachineQueryView(searchParams.get('view') ?? undefined)
  return view && views.includes(view) ? view : 'overview'
}
