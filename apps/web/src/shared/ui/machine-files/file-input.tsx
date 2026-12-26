import type { Ref } from 'react'

/** Opens the file chooser. A click on the input would count as one outside the panel with the button, and close it. */
export const chooseFiles = (input: HTMLInputElement | null) => {
  // Every browser that Rebroid supports has it, but not the DOM of the tests.
  if (typeof input?.showPicker === 'function') input.showPicker()
  else input?.click()
}

/**
 * A hidden input for files, which `chooseFiles` opens. Keep it outside a panel that can close while
 * the person chooses.
 */
export const FileInput = ({
  ref,
  label,
  onChoose
}: {
  ref: Ref<HTMLInputElement>
  label: string
  onChoose: (files: File[]) => void
}) => (
  <input
    ref={ref}
    type='file'
    multiple
    hidden
    aria-label={label}
    onChange={event => {
      const chosen = [...(event.currentTarget.files ?? [])]
      // The same file can be chosen again.
      event.currentTarget.value = ''
      if (chosen.length > 0) onChoose(chosen)
    }}
  />
)
