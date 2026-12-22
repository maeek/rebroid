import { useState } from 'react'

/**
 * The text of a field whose value is kept in another unit or precision than it is typed in. Writing the value's own
 * text back after each key would change what the next key is added to, so the typed text stays as long as it means the
 * current value.
 */
export const useTypedText = <Value>(
  value: Value,
  textOf: (value: Value) => string,
  valueOf: (text: string) => Value
) => {
  const [typed, setTyped] = useState<string | null>(null)
  const text = typed !== null && Object.is(valueOf(typed), value) ? typed : textOf(value)
  return [text, setTyped] as const
}
