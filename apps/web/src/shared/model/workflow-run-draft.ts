/** How a run of unsaved editor changes is labelled wherever its trigger would show. */
const draftRunLabel = 'Draft test'

/** The trigger label for a run, or the draft label when it tested unsaved editor changes. */
export const runTriggerLabel = <Trigger extends string>(
  run: { trigger: Trigger; draft?: boolean },
  labels: Partial<Record<Trigger, string>>
) => (run.draft ? draftRunLabel : (labels[run.trigger] ?? run.trigger))
