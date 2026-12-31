'use client'

import { useState } from 'react'
import { useAction } from '@/hooks/use-action'
import {
  addWebhookListenerAction,
  updateWebhookListenerAction
} from '@/server/orchestrator/automations/webhook-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { bindingIssue, listenerBindings, listenerDraft, useBindingIssueText } from './listener-inputs'
import { useListenerTarget, type ListenerMachines } from './listener-target'
import type { AutomationOption } from '@/shared/contracts/automation'
import type { WebhookListener } from '@/shared/contracts/webhooks'

/** The machine and the inputs of a new or saved webhook listener, and what saves them. */
export const useListenerForm = (
  machines: ListenerMachines,
  workflow: AutomationOption | undefined,
  saved?: WebhookListener
) => {
  const issueText = useBindingIssueText()
  const target = useListenerTarget(machines, workflow, saved)
  const [bindings, setBindings] = useState(() => listenerDraft(saved))
  const [issue, setIssue] = useState('')
  const { run, pending, failure, clearFailure } = useAction()

  const clearError = () => {
    setIssue('')
    clearFailure()
  }

  return {
    target,
    bindings,
    setBindings,
    pending,
    ready: workflow?.inputRevision !== undefined && target.ready,
    error: issue || failure?.message,
    clearError,
    /**
     * Saves the listener. `endpoint` answers the id of its webhook, and may create it: it runs only once the inputs
     * are in order. `onSaved` runs before the form stops being busy.
     */
    save: async (endpoint: () => string | Promise<string>, onSaved: () => void) => {
      if (workflow?.inputRevision === undefined || !target.ready) return
      const { id: workflowId, inputRevision: workflowRevision, inputs = [] } = workflow
      const problem = bindingIssue(workflow, bindings, saved)
      clearError()
      if (problem) {
        setIssue(issueText(problem))
        return
      }
      await run(async () => {
        const endpointId = await endpoint()
        const listener = { workflowRevision, ...target.request(), ...listenerBindings(inputs, bindings, saved) }
        unwrapActionResult(
          saved
            ? await updateWebhookListenerAction({
                id: endpointId,
                listenerId: saved.id,
                listener: { revision: saved.revision, ...listener }
              })
            : await addWebhookListenerAction({ id: endpointId, listener: { workflowId, ...listener } })
        )
        onSaved()
      })
    }
  }
}
