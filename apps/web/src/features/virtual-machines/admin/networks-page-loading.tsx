'use client'

import { useSearchParams } from 'next/navigation'
import { NetworksPageClient } from './networks-page-client'

export const NetworksPageLoading = () => <NetworksPageClient host={useSearchParams().get('host') ?? undefined} />
