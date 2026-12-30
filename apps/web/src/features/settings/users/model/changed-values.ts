import { fieldValuesEqual } from '@/components/ui/field-changes'

/** The fields of a draft that differ from what is saved, so that a save sends nothing else. */
export const changedValues = <Draft extends object>(draft: Draft, saved: Draft): Partial<Draft> =>
  Object.fromEntries(
    Object.entries(draft).filter(([key, value]) => !fieldValuesEqual(value, saved[key as keyof Draft]))
  ) as Partial<Draft>
