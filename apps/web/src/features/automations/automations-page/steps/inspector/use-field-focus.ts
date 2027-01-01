import { useContext, useEffect } from 'react'
import { WorkflowProblemsContext } from '../shared/workflow-problems-context'

const focusable = 'input:not([type="hidden"]), textarea, button, select, [tabindex="0"]'

/** The control that the field is named after, and not a button beside its name. */
const controlIn = (field: HTMLElement) =>
  field.querySelector('label')?.control ?? field.querySelector<HTMLElement>(focusable)

/** A step on a machine does not say which control belongs to which field, so the first empty one is the best guess. */
const firstEmpty = () => {
  const controls = [...document.querySelectorAll<HTMLElement>('[data-step-fields]')]
    .filter(element => element.offsetParent !== null)
    .flatMap(element => [...element.querySelectorAll<HTMLElement>(focusable)])
  return controls.find(control => 'value' in control && control.value === '') ?? controls[0]
}

/** Moves the focus to the field that somebody picked from the list of what is left to do. */
export const useFieldFocus = (stepKey: string) => {
  const { focus } = useContext(WorkflowProblemsContext)
  const field = focus?.stepKey === stepKey ? focus.field : undefined
  useEffect(() => {
    if (!field) return
    // The panel of the step has just been drawn, and a phone still moves its sheet in.
    const frame = requestAnimationFrame(() => {
      const shown = [...document.querySelectorAll<HTMLElement>('[data-step-field]')].find(
        element => element.dataset.stepField === field && element.offsetParent !== null
      )
      // The form of a management step finds its fields itself.
      const target = shown ? controlIn(shown) : undefined
      const isFocused = document.activeElement?.closest('[data-step-fields]')
      const control = target ?? (isFocused ? undefined : firstEmpty())
      control?.scrollIntoView({ block: 'nearest' })
      control?.focus()
    })
    return () => cancelAnimationFrame(frame)
  }, [field, focus])
}
