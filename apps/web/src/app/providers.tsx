'use client'

import { PropsWithChildren, Suspense, useLayoutEffect, useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { usePathname, useSearchParams } from 'next/navigation'
import { listenForPwaInstallPrompt } from '@/features/shell/pwa-install/pwa-install-prompt'
import { refreshBackLayersForRoute } from '@/lib/navigation/back-layers'

// Before anything renders: the browser may offer installation early, and its own banner should stay hidden.
listenForPwaInstallPrompt()

const BackLayerRouteSync = () => {
  const pathname = usePathname()
  const search = useSearchParams()

  useLayoutEffect(() => {
    refreshBackLayersForRoute()
  }, [pathname, search])

  return null
}

const Providers = ({ children }: PropsWithChildren) => {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          // Rebroid is reached on localhost, a LAN or a VPN, so the browser's online flag says nothing about
          // reaching it. With the default mode one `offline` event, which a link change or a VPN reconnect can
          // fire without an `online` after it, pauses every read and action until the page is reloaded.
          mutations: { networkMode: 'always' },
          queries: {
            networkMode: 'always',
            gcTime: 5 * 60 * 1000,
            refetchOnReconnect: true,
            refetchOnWindowFocus: true,
            retry: 2,
            staleTime: 2000
          }
        }
      })
  )

  return (
    <QueryClientProvider client={queryClient}>
      {children}
      <Suspense fallback={null}>
        <BackLayerRouteSync />
      </Suspense>
    </QueryClientProvider>
  )
}

export default Providers
