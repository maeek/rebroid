import { useState, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

/** Wrapper for a test that renders a component which reads or remembers something, with a cache of its own. */
export const WithQueries = ({ children }: { children: ReactNode }) => {
  const [client] = useState(() => new QueryClient())
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}
