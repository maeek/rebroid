# Workflow input editor review

Reviewed the uncommitted workflow input editor against `c47bcf6d`, including new files and the manual-run and schedule paths that consume its declarations.

## Follow-up fixes

| Change | Regression coverage |
| --- | --- |
| API run admission checks the workflow input revision when a caller supplies values. Inputless runs and retries of accepted requests keep working. | [Run admission tests](../apps/orchestrator/src/automations/services/manual-workflow-attachment.spec.ts) · [Public route tests](../apps/web/src/server/public-api/dispatch.spec.ts) |
| Webhook listener creation and updates compare the reviewed workflow revision again in the write transaction. | [Webhook service tests](../apps/orchestrator/src/automations/webhooks/workflow-webhooks.service.spec.ts) |
| A queued run rechecks the token or webhook grant and current capabilities after managed startup, before dispatch. | [Run execution tests](../apps/orchestrator/src/automations/runner/automation-run-execution.service.spec.ts) |
| A single Undo or Redo covers the declaration, pending secret and field binding created from a step. | [Editor save tests](../apps/web/src/features/automations/automations-page/editor/automation-editor-page.spec.tsx) |
| Trigger editors can remove obsolete secret overrides by key with confirmation. Schedule updates that drop saved credentials require the current schedule revision. | [Trigger editor tests](../apps/web/src/features/automations/automations-page/triggers/automation-triggers-page.spec.tsx) · [Schedule service tests](../apps/orchestrator/src/automations/services/automation-triggers.service.spec.ts) |
| An API directory writer also needs `users:manage-admins` to delegate administrator access or reset an administrator password. The mutation checks the target’s membership inside the directory queue. | [Directory route tests](../apps/web/src/server/public-api/directory.spec.ts) · [Token issuance tests](../apps/web/src/server/auth/api-tokens.spec.ts) |

The full repository check passed after these changes, including 1,700 web tests, 1,133 orchestrator tests, OpenAPI validation and the production build. Two additional Playwright checks exercised input creation and binding in desktop and mobile layouts using installed Chrome.

## Original fixes and regression coverage

| Finding | What the regression tests check |
| --- | --- |
| Stale manual-run form | Both viewers discard values when the displayed revision changes. The orchestrator rejects stale values before enqueue and accepts current values. [Managed viewer](../apps/web/src/features/applications/viewer/actions/app-automation-run-action.spec.tsx) · [External viewer](../apps/web/src/features/applications/pages/external-viewer/external-workflow-run.spec.tsx) · [Run admission](../apps/orchestrator/src/automations/services/manual-workflow-attachment.spec.ts) |
| Undo leaves a secret change queued | After Undo, a subsequent save omits a replacement or deletion. Redo restores the pending operation before save. [Editor](../apps/web/src/features/automations/automations-page/editor/automation-editor-page.spec.tsx) · [History](../apps/web/src/features/automations/automations-page/editor/use-automation-editor-history.spec.ts) |
| Visual export accepts a broken input binding | Missing declarations and incompatible types block Save and Export. Repairing a declaration enables both. [Reference checks](../apps/web/src/features/automations/automations-page/steps/shared/automation-step-reference-issues.spec.ts) · [Editor](../apps/web/src/features/automations/automations-page/editor/automation-editor-page.spec.tsx) |
| Removing a declaration deletes its saved secret | Save names the affected credentials and requests confirmation. Cancel preserves the stored secret and leaves the draft open. [Visual editor and YAML save tests](../apps/web/src/features/automations/automations-page/editor/automation-editor-page.spec.tsx) |
| Obsolete schedule overrides prevent repair | Operators can remove obsolete keys, retain other values and save replacement bindings. Removing the last override sends an empty map. [Trigger editor](../apps/web/src/features/automations/automations-page/triggers/automation-triggers-page.spec.tsx) |

## Standards

1. **P2 — Undo can leave a credential change queued.** The input dialog applies the declaration to workflow history and stores secret changes separately. Undoing a combined Required flag and secret edit restores the flag, but a later Save still replaces or deletes the credential. Tie pending operations to the edit that created them and discard them on Undo. Keep plaintext out of serialized history. [Editor state](../apps/web/src/features/automations/automations-page/editor/automation-editor-page.tsx)
2. **P2 — Visual export accepts a missing workflow input.** Pasting a step from another workflow can introduce an undeclared `$input`. The reference check handles step outputs only, so the operator can export YAML that fails orchestrator validation. Include declaration existence and destination compatibility in the checks used by Save and Export. [Reference validator](../apps/web/src/features/automations/automations-page/steps/shared/automation-step-reference-issues.ts) · [Operator guide](operator-console.md)
3. **P2 — Removing a declaration can delete a saved secret without confirmation.** For an unreferenced configured secret, **Remove input** drops its declaration. The next Save discards the encrypted value. Extend the existing confirmation to cover that consequence. [Input dialog](../apps/web/src/features/automations/automations-page/editor/workflow-input-settings.tsx) · [Secret editing requirements](workflow-integrations-plan.md)

## Spec

1. **P1 — A stale manual-run form can expose an operator-entered secret in run history.** Both device viewers submit the value without the revision that classified its field as secret. If another tab saves the same key as text before submission, the runner uses that newer declaration. An existing text assertion can then include the value in its result. Send the revision used to render the form and compare it with the workflow snapshot used to resolve the submitted values. Reject stale submissions and prompt the operator to reopen the form. [Managed run form](../apps/web/src/features/applications/viewer/actions/app-automation-run-action.tsx) · [External run form](../apps/web/src/features/applications/pages/external-viewer/external-workflow-run.tsx) · [Assertion output](../apps/orchestrator/src/automations/commands/generic-automation-commands.service.ts)
2. **P2 — Renaming a workflow input can leave an existing schedule impossible to repair in its editor.** The editor retains the old text override but only renders currently declared fields. Filling in the renamed input submits the hidden obsolete key alongside the new one. The orchestrator rejects the update. Let the operator review and clear obsolete bindings when saving. [Trigger form](../apps/web/src/features/automations/automations-page/triggers/automation-trigger-form-dialog.tsx) · [Trigger form state](../apps/web/src/features/automations/automations-page/triggers/automation-triggers-page-model.ts)
3. **P2 — Undo can change a credential the operator intended to preserve.** This is the same history defect identified in the standards review. Cover both replacement and removal in a regression test that inspects the subsequent save payload.

## Original review verification

All 120 focused tests passed across 18 suites: 68 web editor and binding tests, 15 web run-form and trigger-model tests, and 37 orchestrator input, runner and step-executor tests. The findings come from tracing the affected code paths. The review did not exercise the two-tab timing in a live browser or run the full repository suite.

## Findings before the follow-up fixes, against `c47bcf6d`

The five fixes cover the original browser scenarios. Both viewers send the revision used to render the run form, editor history tracks pending secret changes for standalone edits, visual Save and Export check input references, removal of configured workflow secrets requires confirmation, and the trigger editor can remove obsolete text overrides. The review identified the following gaps in related paths.

| Priority | Finding | Regression case to add |
| --- | --- | --- |
| P1 | The public run API accepts input values while excluding the revision its caller used. A previously secret value can reach assertion history after a same-key change to text. [Request schema](../apps/web/src/server/public-api/workflows.ts) · [Admission](../apps/orchestrator/src/automations/services/automations.service.ts) | A client using the old input revision receives a conflict before enqueue. Runs without supplied inputs still work. |
| P1 | Saving a webhook listener records the latest workflow hash even if the editor showed an older definition. A mapped key can have changed from secret to text in the meantime. [Listener save](../apps/orchestrator/src/automations/webhooks/workflow-webhooks.service.ts) | Creating or updating a mapping from a stale workflow view requires a fresh review. The previous listener approval survives the rejected edit. |
| P1 | Managed-device preparation returns permissions captured before Android startup. Revocation during boot can allow a queued run to start ordinary device commands. [Target preparation](../apps/orchestrator/src/automations/runner/automation-runner-target.service.ts) | Hold a fake target at boot, revoke its token or webhook grant, then complete preparation. The step executor receives no commands. |
| P2 | Creating an input from a step field makes two history entries. One Undo removes the field binding but leaves the declaration and any pending secret in the next save. [Input dialog](../apps/web/src/features/automations/automations-page/editor/workflow-input-settings.tsx) | Create a secret from the field picker, undo once and save. Both the declaration and the secret patch are absent. One Redo before saving restores both. |
| P2 | A managed schedule can retain an encrypted override after its secret declaration disappears. Its editor only lists obsolete text overrides and ordinary schedule edits preserve the unusable binding. [Trigger editor](../apps/web/src/features/automations/automations-page/triggers/automation-trigger-form-dialog.tsx) · [Binding validation](../apps/orchestrator/src/automations/definition/workflow-inputs.ts) | Show only the obsolete key name, allow confirmed removal and verify the schedule runs again while its other overrides survive. |
| P2 | Retargeting a schedule through the public API clears the saved secret map. The revision is optional for this update, so a stale writer can discard a newer credential rotation. [Trigger update](../apps/orchestrator/src/automations/services/automation-triggers.service.ts) | Rotate an override, then submit a retarget based on the earlier revision or without a revision. The rotation survives and the retarget receives a conflict. |

### General security review

At review time, the public directory API made `users:write` effectively administrator-equivalent when issued by a platform admin. It permitted administrator membership and administrator password changes. An interactive account created this way could outlive token revocation. The subsequent fix introduced the separate delegation scope described above. [Directory handlers](../apps/web/src/server/public-api/directory.ts) · [Account service](../apps/web/src/server/auth/user-account-service.ts)

The follow-up used source inspection of tracked changes, new files and regression tests. `git diff --check HEAD` passed. No runtime tests ran during this pass.
