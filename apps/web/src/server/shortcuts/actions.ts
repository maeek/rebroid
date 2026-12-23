'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { runSafeAction } from '@/server/actions/safe-action'
import { PublicActionError } from '@/server/errors/public-action-error'
import { parseRouteInput } from '@/server/http/route-input'
import { executeShortcut, validateShortcutExecution } from '@/server/orchestrator/automations/shortcut-execution'
import { assertMayUseKind } from '@/server/orchestrator/automations/target-permissions'
import {
  deleteShortcuts,
  getShortcut,
  saveShortcut,
  saveDeviceShortcut
} from '@/server/persistence/workflow-shortcuts-repository'
import { shortcutTargetKind } from '@/shared/model/shortcut-target'
import { personalShortcutUser, shortcutUser } from './access'
import { listShortcutDeviceOptions } from './queries'
import { deviceShortcutInput, reviewedShortcutInputs, shortcutIdentity, workflowShortcutInput } from './schemas'
import type {
  DeviceShortcutInput,
  ReviewedShortcutInputs,
  ShortcutIdentity,
  WorkflowShortcutInput
} from '@/shared/contracts/workflow-shortcut'

/** A container is kept by its name, so the shortcut follows it when Compose creates it again. */
const withoutContainerId = ({ target, ...settings }: WorkflowShortcutInput): WorkflowShortcutInput => ({
  ...settings,
  target: target.kind === 'container' ? { kind: target.kind, name: target.name } : target
})

function refreshShortcutPages() {
  revalidatePath('/(protected)/(standard)', 'layout')
}

export async function saveShortcutAction(input: WorkflowShortcutInput, existing?: ShortcutIdentity) {
  return runSafeAction(
    async () => {
      const user = await shortcutUser()
      const identity = parseRouteInput(shortcutIdentity.optional(), existing)
      const settings = parseRouteInput(
        workflowShortcutInput,
        input,
        'Check the shortcut name, workflow, target and run settings.'
      )
      if (identity) {
        const stored = getShortcut(user.ownerUserId, identity)
        if (stored.kind === 'device') throw wrongShortcut()
        assertMayUseKind(user, shortcutTargetKind(stored.target))
      }
      const labels = await validateShortcutExecution(user, settings)
      const saved = saveShortcut(user.ownerUserId, withoutContainerId(settings), labels, identity)
      refreshShortcutPages()
      return saved
    },
    { fallbackMessage: 'Could not save this shortcut. Check the workflow and target.' }
  )
}

export async function saveDeviceShortcutAction(input: DeviceShortcutInput, existing?: ShortcutIdentity) {
  return runSafeAction(
    async () => {
      const user = await personalShortcutUser(input?.target?.kind === 'external')
      const value = parseRouteInput(deviceShortcutInput, input, 'Check the shortcut name and device.')
      const identity = parseRouteInput(shortcutIdentity.optional(), existing)
      if (identity && getShortcut(user.ownerUserId, identity).kind !== 'device') throw wrongShortcut()
      const options = await listShortcutDeviceOptions(user, value.target.kind)
      const target = options.find(item => item.id === value.target.targetDeviceId && item.kind === value.target.kind)
      if (!target) throw new PublicActionError('This device is unavailable.', { code: 'not_found', status: 404 })
      const saved = saveDeviceShortcut(user.ownerUserId, value, target.name, identity)
      refreshShortcutPages()
      return saved
    },
    { fallbackMessage: 'Could not save this device shortcut.' }
  )
}

const wrongShortcut = () =>
  new PublicActionError('This shortcut is unavailable for that action.', { code: 'not_found', status: 404 })

export async function deleteWorkflowShortcutAction(id: string, revision: number) {
  return runSafeAction(
    async () => {
      const user = await shortcutUser()
      const identity = parseRouteInput(shortcutIdentity, { id, revision })
      if (getShortcut(user.ownerUserId, identity).kind === 'device') throw wrongShortcut()
      deleteShortcuts(user.ownerUserId, [identity])
      refreshShortcutPages()
      return null
    },
    { fallbackMessage: 'Could not remove the selected shortcut.' }
  )
}

export async function deleteShortcutAction(id: string, revision: number) {
  return deleteShortcutsAction([{ id, revision }])
}

export async function deleteShortcutsAction(shortcuts: ShortcutIdentity[]) {
  return runSafeAction(
    async () => {
      const user = await personalShortcutUser(false)
      const identities = parseRouteInput(z.array(shortcutIdentity).min(1), shortcuts)
      for (const identity of identities) {
        const saved = getShortcut(user.ownerUserId, identity)
        if (saved.kind !== 'device' && !user.canRunWorkflows) throw wrongShortcut()
      }
      deleteShortcuts(user.ownerUserId, identities)
      refreshShortcutPages()
      return null
    },
    { fallbackMessage: 'Could not remove the selected shortcuts.' }
  )
}

export async function runShortcutAction(
  id: string,
  revision: number,
  invocationKey: string,
  reviewed?: ReviewedShortcutInputs
) {
  return runSafeAction(
    async () => {
      const user = await shortcutUser()
      const saved = getShortcut(user.ownerUserId, parseRouteInput(shortcutIdentity, { id, revision }))
      if (saved.kind === 'device') throw wrongShortcut()
      return executeShortcut(
        user,
        saved,
        {
          shortcutId: saved.id,
          shortcutRevision: saved.revision,
          invocationKey: parseRouteInput(z.uuid(), invocationKey)
        },
        parseRouteInput(reviewedShortcutInputs.optional(), reviewed)
      )
    },
    { fallbackMessage: 'Could not run this shortcut. Check the workflow and target.' }
  )
}
