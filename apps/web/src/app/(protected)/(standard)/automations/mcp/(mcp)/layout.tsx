import type { ReactNode } from 'react'
import { McpPageEntry } from '@/features/settings/assistants/mcp-page-entry'

/** Keeps the page while the sections below change. */
export default function McpLayout({ children }: { children: ReactNode }) {
  return <McpPageEntry>{children}</McpPageEntry>
}
