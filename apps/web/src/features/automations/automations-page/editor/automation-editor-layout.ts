// Below xl the panes stack. From xl the step sequence takes --workflow-outline-width and a resize handle sits between.
export const automationVisualWorkspaceClassName =
  'grid min-w-0 items-start gap-3 xl:grid-cols-[minmax(20rem,var(--workflow-outline-width,38%))_2.5rem_minmax(24rem,1fr)] xl:gap-0'

// Stacked below xl, the column keeps a readable width instead of stretching rows across a tablet.
export const automationVisualPrimaryClassName = 'grid min-w-0 content-start max-xl:w-full max-xl:max-w-3xl'

export const automationVisualSecondaryDesktopClassName =
  'contents xl:sticky xl:top-[calc(var(--workflow-toolbar-bottom)+var(--workflow-workspace-gap))] xl:block xl:min-w-0'
