'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseRouteInput } from '@/server/http/route-input'
import { executeShortcut, validateShortcutExecution } from '@/server/orchestrator/automations/shortcut-execution'
import { deleteShortcut, getShortcut, saveShortcut } from '@/server/persistence/workflow-shortcuts-repository'
import {
  shortcutIdentity,
  workflowShortcutInput,
  type ShortcutIdentity,
  type WorkflowShortcutInput
} from '@/shared/contracts/workflow-shortcut'
import { shortcutUser } from './access'

function refreshShortcutPages() {
  for (const path of ['/apps', '/devices', '/platform']) revalidatePath(path)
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
      if (identity) getShortcut(user.ownerUserId, identity)
      const labels = await validateShortcutExecution(user, settings)
      const saved = saveShortcut(user.ownerUserId, settings, labels, identity)
      refreshShortcutPages()
      return saved
    },
    { fallbackMessage: 'Could not save this shortcut. Check the workflow and target.' }
  )
}

export async function deleteShortcutAction(id: string, revision: number) {
  return runSafeAction(
    async () => {
      const user = await shortcutUser()
      deleteShortcut(user.ownerUserId, parseRouteInput(shortcutIdentity, { id, revision }))
      refreshShortcutPages()
      return null
    },
    { fallbackMessage: 'Could not remove this shortcut.' }
  )
}

export async function runShortcutAction(id: string, revision: number, invocationKey: string) {
  return runSafeAction(
    async () => {
      const user = await shortcutUser()
      const saved = getShortcut(user.ownerUserId, parseRouteInput(shortcutIdentity, { id, revision }))
      return executeShortcut(user, saved, {
        shortcutId: saved.id,
        shortcutRevision: saved.revision,
        invocationKey: parseRouteInput(z.uuid(), invocationKey)
      })
    },
    { fallbackMessage: 'Could not run this shortcut. Check the workflow and target.' }
  )
}
