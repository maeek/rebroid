'use client'

import type { ReactNode } from 'react'
import { FloatingViewerControls } from '@/features/applications/viewer/display/viewer-control-bar/floating/floating-viewer-controls'
import { StandardViewerControls } from '@/features/applications/viewer/display/viewer-control-bar/standard/standard-viewer-controls'

type ViewerControlBarProps = {
  mode?: 'bar' | 'floating'
  clipboard?: ReactNode
}

export const ViewerControlBar = ({ mode = 'bar', clipboard }: ViewerControlBarProps) =>
  mode === 'floating' ? <FloatingViewerControls clipboard={clipboard} /> : <StandardViewerControls />
