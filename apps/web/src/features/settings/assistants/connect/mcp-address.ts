import { useSyncExternalStore } from 'react'
import { mcpPath } from '@/shared/contracts/api-token'

/** Where assistants connect. Empty until the browser shows the page, because only it knows the address of the console. */
export const useMcpAddress = () =>
  useSyncExternalStore(
    () => () => undefined,
    () => window.location.origin + mcpPath,
    () => ''
  )
