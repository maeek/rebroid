'use client'

import { actionOk } from '@/shared/actions/action-result'
import { ShortcutList } from './shortcut-list'
import type { SavedShortcut, WorkflowShortcut } from '@/shared/contracts/workflow-shortcut'

const savedShortcut = {
  id: 'preview-shortcut',
  name: 'Morning stock check',
  target: {
    kind: 'managed',
    targetDeviceId: 'gallery-app-1',
    startPolicy: 'require-running',
    profile: { binding: 'current' }
  },
  targetName: 'Warehouse scanner',
  workflowName: 'Check stock',
  automationId: 'stock-check',
  presentation: 'stay-here',
  revision: 1,
  schemaVersion: 1,
  createdAt: '',
  updatedAt: ''
} satisfies WorkflowShortcut

export function ShortcutsPreview({ empty = false, large = false }: { empty?: boolean; large?: boolean }) {
  const savedShortcuts: SavedShortcut[] = [savedShortcut]
  if (large) {
    savedShortcuts.push({
      ...savedShortcut,
      id: 'preview-evening-shortcut',
      name: 'Check remaining stock across the warehouse before the evening shift'
    })
    savedShortcuts.push({
      kind: 'device',
      id: 'preview-machine-shortcut',
      name: 'Build server',
      targetName: 'Build server',
      target: { kind: 'virtual-machine', hostId: 'lab', uuid: 'a0000000-0000-4000-8000-000000000001' },
      picture: { icon: 'debian' },
      revision: 1,
      schemaVersion: 1,
      createdAt: '',
      updatedAt: ''
    })
  }
  savedShortcuts.push({
    kind: 'device',
    id: 'preview-device-shortcut',
    name: savedShortcut.targetName,
    targetName: savedShortcut.targetName,
    target: { kind: 'managed', targetDeviceId: savedShortcut.target.targetDeviceId },
    revision: 1,
    schemaVersion: 1,
    createdAt: '',
    updatedAt: ''
  })
  return (
    <ShortcutList
      scope='all'
      ownerId='preview-owner'
      initial={actionOk(empty ? [] : savedShortcuts)}
      canStart
      canPinProfile
    />
  )
}
