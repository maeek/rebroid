'use client'

import { useEffect, useRef } from 'react'

export function useMachineWorkspaceHeight(enabled = true) {
  const workspaceRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const workspace = workspaceRef.current
    if (!workspace || !enabled) return
    const resize = () => {
      const bounds = workspace.getBoundingClientRect()
      const viewportHeight = document.documentElement.clientHeight
      // An adopted machine can place a tall console above the editor. Its page scrolls to the editor,
      // which then has an entire viewport available. Standalone hardware pages fit below their header.
      const belowConsole = workspace.closest('[data-stacked-viewer]') !== null
      const availableHeight = belowConsole ? viewportHeight : viewportHeight - (bounds.top + window.scrollY)
      workspace.style.setProperty('--machine-workspace-left', `${bounds.left}px`)
      workspace.style.setProperty('--machine-workspace-right', `${Math.max(0, window.innerWidth - bounds.right)}px`)
      workspace.style.setProperty('--device-editor-height', `${Math.max(320, availableHeight - 8)}px`)
    }
    resize()
    window.addEventListener('resize', resize)
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(resize)
    if (workspace.parentElement) observer?.observe(workspace.parentElement)
    return () => {
      window.removeEventListener('resize', resize)
      observer?.disconnect()
    }
  }, [enabled])

  return workspaceRef
}
