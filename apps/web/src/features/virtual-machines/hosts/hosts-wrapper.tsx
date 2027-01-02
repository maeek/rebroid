import type { ReactNode } from 'react'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'

/** What the pages of hosts need around them in a test. */
export const HostsWrapper = ({ children }: { children: ReactNode }) => (
  <FeatureFlagsProvider>
    <QueryClientWrapper>{children}</QueryClientWrapper>
  </FeatureFlagsProvider>
)
