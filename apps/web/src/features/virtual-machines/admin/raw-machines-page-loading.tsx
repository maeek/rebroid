'use client'

import { useSearchParams } from 'next/navigation'
import { RawMachinesPageClient } from './raw-machines-page-client'

export const RawMachinesPageLoading = () => <RawMachinesPageClient host={useSearchParams().get('host') ?? undefined} />
