import type { ReactNode } from 'react'
import { AlertsPageEntry } from '@/features/alerts/alerts-page-entry'

/** Keeps the page while the sections below change. */
export default function AlertsLayout({ children }: { children: ReactNode }) {
  return <AlertsPageEntry>{children}</AlertsPageEntry>
}
