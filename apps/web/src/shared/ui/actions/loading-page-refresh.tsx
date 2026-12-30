import { PlatformPageRefreshButton } from './platform-page-refresh-button'

const wait = () => undefined

/** The refresh button of a page that is read already, so that it does not appear only afterwards. */
export const LoadingPageRefresh = () => (
  <PlatformPageRefreshButton
    isRefreshing
    onRefresh={wait}
  />
)
