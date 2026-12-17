# Error handling: direction and plan

Scope: how failures travel from the orchestrator through the BFF to the console, and how the console presents them. This builds on [error-state-inventory.md](error-state-inventory.md), which covered rendering sites one by one. That pass made individual surfaces safe and consistent. This plan is about the **model underneath**, which is what still produces messages like the one below.

Paths are relative to `apps/`.

## 1. The screenshot, dissected

> **App failed** — Persisted start job does not match application state error/error. ▾ Error details: provisioning — [Inspect failure]

| Problem | Cause |
| --- | --- |
| The original failure is gone. The app was already `error/error` when the orchestrator restarted, and recovery replaced `lastError` with its own bookkeeping message. | `orchestrator/src/android-apps/lifecycle/services/android-apps-lifecycle-recovery.service.ts` `failInconsistentJob` always writes a new `lastError`, even when the app already failed. |
| The headline is generic ("App failed") and the body is internal jargon ("persisted job", "error/error"). | `deriveApplicationError` returns code `unknown` and no hint, so `deriveStatusDetail` falls back to the raw `statusMessage`. |
| "Error details" holds a single lowercase word: `provisioning`. | The details render `phase` and hide `code` when it is `unknown`. Nothing else is structured. |
| The only action is to investigate. There's no "Start again", and someone without diagnose permission gets no action at all. | `app-viewer-status-section.tsx` only offers "Inspect failure", gated on `canDiagnose`. |
| The phase is wrong. The job was a *start* job and the app had already failed, but the phase says `provisioning` because the timestamps suggest it. | `deriveApplicationErrorPhase` infers the phase from timestamps after the fact. |

Every row comes from the same root cause: **failures are stored and passed around as free text, then classified again later by pattern matching.**

## 2. What to keep

The foundation is sound. Don't rebuild it:

- `ActionResult` / `ActionError` with `code`, `requestId` and `fieldErrors` (`web/src/shared/actions/action-result.ts`), and `runSafeAction` / `runRouteHandler` as the single conversion point.
- `PublicActionError` as the explicit marker that a message is safe to show.
- Request IDs that travel from the BFF to the orchestrator and show up in `FailureDetails`.
- `Notice`, `StateView`, `PageLoadFailure`, `FailureDetails` and toasts as the presentation primitives.
- The policy that raw upstream text never reaches public results (AGENTS.md).

## 3. Systemic problems

### 3.1 Errors are strings and get classified by string matching

- `deriveApplicationError` classifies with `message === 'Managed container no longer exists.'`, `startsWith('Managed container ')` and `includes('OOM-killed')`.
- `useApplicationActionRunner` decides whether to sign the user out with a regex: `/session|sign in|unauthenticated|unauthorized|authentication/i`. Any error message that mentions "session" signs them out.
- `workflowRunFailureMessage` special-cases `'fetch failed'`. `getDisplayErrorMessage` matches Next.js and browser error substrings.

Rewording a message silently changes how the failure is classified and what the user sees.

### 3.2 Two opposite exposure policies

- **Action errors hide everything.** Only about 37 of roughly 417 orchestrator `throw new …Exception` sites carry a `code`. The web maps about 16 codes by hand, in feature-specific files. Everything else becomes the fallback message. A clear orchestrator 409, *"Cannot stop an application being removed."*, reaches the user as *"Could not stop app."*.
- **Lifecycle state exposes everything.** Start, provisioning, APK install and removal failures store `getErrorMessage(error)` (raw Docker, ADB or engine text) in both `statusMessage` and `lastError`. That text becomes the description of the main notice, for anyone who can see the app.

So the precise messages get hidden, and the raw ones get shown.

### 3.3 Fallbacks that guess

`recreateApplicationAction` falls back to *"Make sure the app is stopped and try again."* for *any* failure, including the orchestrator being unreachable. A fallback has to describe the outcome. It must never guess the cause.

### 3.4 Surfaces disagree on anatomy

- Toasts append `Reference: <id>` to the description text (`getDisplayErrorMessage`). Notices and state views put the reference in a disclosure.
- Some local validation goes to a toast, for example *"New passwords do not match"* in `account-password-settings.tsx`.
- Titles mix styles: "Could not …", "Activity event unavailable." with a trailing period, "App needs attention", "App failed".
- Retry appears whether or not the failure is retryable. `applicationError.retryable` already exists, but the UI never reads it.

### 3.5 Recovery destroys evidence

Startup recovery overwrites the real failure (section 1). More generally, a failure record should only ever be *appended to*: a later failure must not erase an earlier one.

## 4. Target model

### 4.1 One error vocabulary, owned by the orchestrator

- Add a **global exception filter** in the orchestrator, so every non-2xx response has one shape:
  ```ts
  { statusCode, code, message, fields?, retryable?, meta? }
  ```
  `code` is always present. Uncoded `HttpException`s get a code derived from their status (`conflict`, `validation`, …). Unknown errors become `internal`, with the message replaced and the original logged.
- Keep a **code registry** per module, such as `android-apps/errors.ts` (`'app_already_removing' | 'lifecycle_interrupted' | …`). Expose it as an enum in OpenAPI so the generated contracts give the web an exhaustive union.
- The `message` stays written for operators, as most of them already are. Whether the web may show it is the web's decision, made by `code` (section 4.3).

### 4.2 Structured persisted failures

Replace `lastError: string` plus classification after the fact with a record written at the point of failure:

```ts
failure: {
  code: ApplicationFailureCode      // set by the code that caught it
  operation: 'provision' | 'start' | 'install_apk' | 'remove' | 'recreate' | 'recovery'
  stage: AndroidApplicationLifecycleStage  // the stage it failed in, not inferred
  retryable: boolean
  technical: string                 // raw Docker/ADB text, diagnose-only
  exitCode?: number
  occurredAt: Date
  cause?: { code; technical; occurredAt }  // the earlier failure, if any
}
```

- Docker and container helpers throw typed errors (such as `ContainerExitedError` or `ContainerOomKilledError`; `ContainerCommandFailedException` already exists). The catch site maps the error type to a `code`, with no string parsing.
- `statusMessage` goes back to describing *progress*. It is never the store for raw failure text.
- `deriveApplicationError` and `errorStatusTitle` go away. The presentation moves to the web (4.3).
- Prerelease: edit the schema directly (AGENTS.md).

### 4.3 One presentation catalog in the web

Add a single module per domain, for example `web/src/shared/model/failures/`:

```ts
presentFailure(code, context) → {
  title, description,           // user language
  severity: 'danger' | 'warning',
  actions: ('retry' | 'start' | 'recreate' | 'open_settings' | 'inspect' | …)[],
  showTechnical: boolean        // allowed to reveal `technical` to this viewer?
}
```

- It covers every code exhaustively. With a `satisfies Record<Code, …>`, adding a code in the orchestrator breaks the web build until someone writes copy for it.
- It replaces the ad hoc `details?.code === …` branches in `safe-action.ts`, `create-application-error.ts`, `workflow-run-failure.ts` and similar files.
- The **public passthrough allowlist** lives here: codes whose orchestrator `message` can be shown as is. Everything else gets catalog copy.
- Session handling keys on `code === 'unauthenticated'`. The regex goes away.

### 4.4 Raw detail is diagnose-only

`technical` text, container exit codes and upstream messages appear only in the details disclosure, and only when the viewer has diagnose capability. Other users see the catalog copy and a reference ID they can pass to an administrator. This brings app status in line with the AGENTS.md rule on raw upstream failures.

## 5. Where an error goes

| Situation | Surface | Notes |
| --- | --- | --- |
| Invalid field (client or server) | Inline under the field. For a long form, add a summary `Notice` at the top. | Never a toast. Focus the first invalid field. |
| Action fails and its control stays on screen (dialog, panel, form) | Inline `Notice` next to the control | Keep the user's input. |
| Action fails from a menu, row action or shortcut that goes away | Danger toast | Title states the outcome; reference goes in a disclosure, not appended to the text. |
| A resource is in a failed state (app, run, upload) | `Notice` on the resource, plus a state badge in lists | Lasts until resolved. Recovery actions first. |
| A section's read fails | Section `StateView`, or keep stale data with a warning `Notice` | Prefer stale data to an empty panel. |
| A page's read fails | `PageLoadFailure` or route `error.tsx` | |
| Orchestrator or engine unreachable | One shell-level banner (extend `platform-health-context`) | Widgets lower down hold back duplicate copies of it. |
| Background work started earlier (workflow runs, scheduled tasks) | Status on the run, plus an Activity event | Toast only if the user started it in this tab. |
| Session expired | Redirect to sign-in with a return path | Keyed on code. |

## 6. Anatomy and copy

Every error surface has the same parts, in this order:

1. **Title**: the outcome, in sentence case, with no trailing period, in about six words or fewer. Example: *Couldn't start the app*. Not "App failed" or "Error".
2. **Description**: the likely cause in plain words, then the next step, in one or two sentences. No internal nouns (job, reservation, lifecycle stage, persisted).
3. **Actions**: the recovery action first (Start again, Retry, Recreate, Open network settings), then the investigation action (Inspect failure, View logs). Show Retry only when `retryable`. **Always offer at least one action.**
4. **Details disclosure**: labelled rows, not bare values: *Stage*, *Operation*, *Code*, *Exit code*, *When*, *Reference*, *Technical message* (diagnose only), with a single Copy button for all of it. Show human labels for enum values.

Copy rules:

- Say "Couldn't …" consistently, or "Could not …" consistently. Pick one.
- Never repeat the title in the description.
- A fallback states the outcome ("Couldn't recreate the app.") and the reference. It never guesses a cause.
- Name the person who can act when it isn't the viewer: "Ask a platform administrator to …".

## 7. The screenshot, redesigned

Orchestrator:

- If the app is already in `error` when recovery finds its job, **discard the job and keep the existing failure**.
- Otherwise, record `failure.code = 'lifecycle_interrupted'` with `operation` from the job kind and `cause` set to any previous failure.

Console, for the interrupted case:

> **Start was interrupted**
> Rebroid restarted while this app was starting. Start it again to continue.
> [Start app] [Inspect failure]
> ▸ Details — Operation: Start · Stage: Booting Android · Code: lifecycle_interrupted · When: 14:02 · Reference: …

For the preserved original failure (say, an OOM kill):

> **App stopped: out of memory**
> The host ran out of memory for this app. Raise its memory limit or free memory on the host, then start it again.
> [Start app] [Edit resources] [Inspect failure]

## 8. Rollout

Each phase can ship on its own and leaves things better than it found them.

0. **Stop losing evidence (small).** Fix `failInconsistentJob` so it doesn't overwrite an existing failure. Rewrite the recovery messages. Add a recovery action to `AppViewerStatusSection` for viewers without diagnose permission. Label the rows in the details disclosure.
1. **Orchestrator envelope.** Add the global exception filter, a code on every response, and per-module code registries, starting with `android-apps` and `docker`. Regenerate the contracts.
2. **Structured app failures.** Add the `failure` record, typed container errors and the `technical` field. Delete `deriveApplicationError` and `deriveApplicationErrorPhase`.
3. **Web failure catalog.** Add `presentFailure`, with exhaustive coverage of the generated codes and a passthrough allowlist. Migrate `safe-action.ts` and the feature mappers to it. Replace the session regex with a code check.
4. **Surface consolidation.** Add a `toastFailure(actionError)` helper with the reference in a disclosure. Move local validation inline. Settle on one title style. Show Retry only when `retryable`.
5. **Other domains.** Workflows (merge `workflow-run-failure.ts` into the catalog), external devices, platform services and uploads.

## 9. Guardrails

- **Contract test**: every orchestrator error code has a `presentFailure` entry. The type check enforces it, and a spec lists the codes that may pass messages through.
- **Lint or spec**: forbid `getDisplayErrorMessage(error)` as a toast `description` outside the helper, and forbid `.message.includes(` / `startsWith(` on error values.
- **Failure gallery**: extend `shared/testing/page-failure-preview.tsx` into a preview that renders every catalog entry at every surface scope. That one page is where copy and layout get reviewed.
- **Recovery spec**: an orchestrator restart during each job kind keeps the original failure and produces `lifecycle_interrupted`.

## Implementation status (2026-12-10)

Phases 0–5 and the guardrails are implemented in the working tree (uncommitted).

- Orchestrator: one error envelope `{ statusCode, code, message, fields?, retryable? }` from a global filter; a code registry with a source-scan spec; structured `failure` replaces `lastError`; recovery keeps parked failed jobs.
- Web: code catalogs in `shared/model/failures/`; the failure notice offers Start app / Edit runtime / Edit resources / Inspect failure with labelled details; toasts keep the request reference in an Error details disclosure; session sign-out only on the `unauthenticated` code.
- Review gallery: `/skeleton-contract-test?editor=failure-gallery` (needs `ENABLE_SKELETON_CONTRACT_ROUTE=1`).

Left to do:

- Regenerate `openapi.json` from a running orchestrator (`pnpm openapi:generate --contract=orchestrator --fetch`); it was edited by hand.
- Reset local SQLite databases: `android_devices.lastError` is now `failure`.
- Inline-error call sites still use `getDisplayErrorMessage`, which appends "Reference: …" as text.
- `activity-events-table.tsx` still has the toast title "Activity event unavailable." (left alone because it has uncommitted edits).
