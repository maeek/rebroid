'use client'

import type { ComponentProps } from 'react'
import { UnsavedChangesGuard } from '../unsaved-changes-dialog'
import { UnsavedChangesBar } from './unsaved-changes-bar'

/**
 * The save bar of a form, and the question before leaving it with unsaved changes. `dirty` is for a form with unsaved
 * work that the bar does not count, such as an upload.
 */
export const UnsavedChanges = ({
  dirty,
  ...bar
}: ComponentProps<typeof UnsavedChangesBar> & Partial<Pick<ComponentProps<typeof UnsavedChangesGuard>, 'dirty'>>) => (
  <>
    <UnsavedChangesBar {...bar} />
    <UnsavedChangesGuard
      dirty={dirty ?? bar.changeCount > 0}
      onDiscard={bar.onDiscard}
    />
  </>
)
