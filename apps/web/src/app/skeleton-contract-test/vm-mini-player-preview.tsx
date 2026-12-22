'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { TooltipProvider } from '@/components/ui/tooltip'
import { PinnedViewerProvider } from '@/features/applications/viewer/mini-player/pinned-viewer-provider'
import { ConsoleShellPreview } from '@/features/shell/components/console-shell-preview'
import { previewDetail } from '@/features/virtual-machines/admin/raw-machines-preview'
import { VmDockedConsole } from '@/features/virtual-machines/console/vm-docked-console'
import { pagePath } from '@/shared/navigation/path'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import { installConsolePreviewMint } from './console-player-preview'

if (typeof window !== 'undefined') {
  const closes = new URLSearchParams(window.location.search).get('closes')
  installConsolePreviewMint(closes === 'idle' || closes === 'revoked' ? closes : undefined)
}

/** A machine's console under the real mini-player provider, with a switch that leaves the machine's page. */
export const VmMiniPlayerPreview = ({ abilities }: { abilities?: string }) => {
  const [onPage, setOnPage] = useState(true)
  const granted =
    abilities === 'view-only'
      ? virtualMachineAbilities({ 'virtual-machines:view': true, 'virtual-machines:open-console': true }, false)
      : virtualMachineAbilities({}, true)
  return (
    <TooltipProvider>
      <PinnedViewerProvider>
        <ConsoleShellPreview>
          <div className='flex flex-col gap-4 p-4'>
            <div>
              <Button
                variant='outline'
                onClick={() => setOnPage(value => !value)}
              >
                {onPage ? 'Leave the machine page' : 'Back to the machine page'}
              </Button>
            </div>
            {onPage ? (
              <VmDockedConsole
                hostId={previewDetail.machine.hostId}
                uuid={previewDetail.machine.uuid}
                initial={previewDetail}
                abilities={granted}
                fullPageHref={pagePath('/viewer/vm/[hostId]/[uuid]', { hostId: 'local', uuid: 'preview' })}
                className='w-full'
              />
            ) : (
              <h1 className='text-lg font-medium'>Another page</h1>
            )}
          </div>
        </ConsoleShellPreview>
      </PinnedViewerProvider>
    </TooltipProvider>
  )
}
