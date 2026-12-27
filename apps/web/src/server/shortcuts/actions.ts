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
  saveMachineShortcut,
  saveShortcut
} from '@/server/persistence/workflow-shortcuts-repository'
import { shortcutTargetKind } from '@/shared/model/shortcut-target'
import { personalShortcutUser, shortcutUser } from './access'
import { readShortcutMachines } from './machines'
import { machineShortcutInput, reviewedShortcutInputs, shortcutIdentity, workflowShortcutInput } from './schemas'
import type {
  MachineShortcut,
  MachineShortcutInput,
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

export async function saveMachineShortcutAction(input: MachineShortcutInput, existing?: ShortcutIdentity) {
  return runSafeAction(
    async (): Promise<MachineShortcut> => {
      const user = await personalShortcutUser()
      const value = parseRouteInput(machineShortcutInput, input, 'Check the shortcut name and machine.')
      const identity = parseRouteInput(shortcutIdentity.optional(), existing)
      if (identity && getShortcut(user.ownerUserId, identity).kind !== 'device') throw wrongShortcut()
      const machines = await readShortcutMachines(user, new Set([value.target.kind]))
      const machine = machines.find(value.target)
      if (!machine) {
        if (machines.mayExist(value.target))
          throw new PublicActionError('Could not check this machine. Try again.', {
            code: 'upstream_unavailable',
            status: 503
          })
        throw new PublicActionError('This machine is unavailable.', { code: 'not_found', status: 404 })
      }
      const saved = saveMachineShortcut(user.ownerUserId, value, machine.name, identity)
      refreshShortcutPages()
      return { ...saved, picture: machine.picture }
    },
    { fallbackMessage: 'Could not save this shortcut.' }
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
      const user = await personalShortcutUser()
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
