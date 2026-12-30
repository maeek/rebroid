import { usePathname } from 'next/navigation'
import { afterClosingBackEntry } from '@/lib/navigation/back-layers'
import { pagePath, withQuery } from '@/shared/navigation/path'
import { leaveDetails, useGridDetails } from '@/shared/ui/data-grid/use-grid-details'

/** The list as it is filtered now, with this APK open or with none. The link from a device has done its work by then. */
const hrefFor = (apk: string | null) => {
  const query = new URLSearchParams(window.location.search)
  query.delete('app')
  return withQuery(apk ? pagePath('/registry/apks/[id]', { id: apk }) : pagePath('/registry/apks'), query)
}

/**
 * The APK whose details the address opens, and ways to open another one or none without loading the page again.
 * `linkedId` is the one that a link from a device means. `panel` is there where the details fit beside the list.
 */
export const useInspectedApk = (linkedId?: string) => {
  const segment = usePathname().split('/')[3]
  const inspectedId = segment ? decodeURIComponent(segment) : (linkedId ?? null)
  const panel = useGridDetails({ openId: inspectedId, hrefFor })
  return {
    inspectedId,
    panel,
    open: (apk: string) => {
      if (panel) panel.open(apk)
      else window.history.replaceState(null, '', hrefFor(apk))
    },
    close: () => afterClosingBackEntry(() => leaveDetails(hrefFor(null)))
  }
}
