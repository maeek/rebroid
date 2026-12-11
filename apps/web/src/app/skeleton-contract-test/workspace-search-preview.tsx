'use client'

import type { ReactNode } from 'react'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ConsoleShellPreview } from '@/features/shell/components/console-shell-preview'
import { WorkspaceSearchProvider } from '@/features/shell/search/workspace-search-provider'
import { ShortcutSidebar } from '@/features/shortcuts/shortcut-sidebar'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'

export function WorkspaceSearchPreview({ children, enabled = true }: { children: ReactNode; enabled?: boolean }) {
  const shell = (
    <TooltipProvider>
      <ConsoleShellPreview
        shortcuts={
          <ShortcutSidebar initialCollapsed>
            <span>Saved devices</span>
          </ShortcutSidebar>
        }
      >
        {children}
      </ConsoleShellPreview>
    </TooltipProvider>
  )
  if (!enabled) return shell
  return (
    <FeatureFlagsProvider>
      <WorkspaceSearchProvider
        user={{ name: 'Test operator', avatarDataUrl: null, isPlatformAdmin: false, canBrowseApks: true }}
      >
        {shell}
      </WorkspaceSearchProvider>
    </FeatureFlagsProvider>
  )
}
