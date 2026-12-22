import { usePathname } from 'next/navigation'
import { pagePath, withQuery } from '@/shared/navigation/path'

/** The APK the address opens in the list, and a way to open another one without loading the page again. */
export const useInspectedApk = () => {
  const id = usePathname().split('/')[3]
  const inspect = (apk: string | null, query = new URLSearchParams(window.location.search)) =>
    window.history.replaceState(
      null,
      '',
      withQuery(apk ? pagePath('/registry/apks/[id]', { id: apk }) : pagePath('/registry/apks'), query)
    )
  return { inspectedId: id && decodeURIComponent(id), inspect }
}
