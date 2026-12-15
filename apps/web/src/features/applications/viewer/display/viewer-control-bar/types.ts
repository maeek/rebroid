import type { ReactNode } from 'react'
import type { ApplicationViewerControlCommand } from '@/shared/contracts/application'

export type SendControl = (command: ApplicationViewerControlCommand) => void

export type ControlCommandState = (command: ApplicationViewerControlCommand) => boolean

export type ControlIconRenderer = (command: ApplicationViewerControlCommand, icon: ReactNode) => ReactNode

/** A device command button. Its label is `viewer.controls.commands.<command>`. */
export type IconControl = {
  command: ApplicationViewerControlCommand
  icon: ReactNode
}
