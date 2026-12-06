'use client'

import { useState, type ComponentPropsWithRef } from 'react'
import styles from './connection-setup.module.css'

type VerificationCodeProps = Pick<
  ComponentPropsWithRef<'input'>,
  'id' | 'aria-describedby' | 'aria-invalid' | 'ref' | 'readOnly'
> & {
  value: string
  onCodeChange: (value: string) => void
}

const length = 6

export function VerificationCodeInput({ value, onCodeChange, ...inputProps }: VerificationCodeProps) {
  const [selection, setSelection] = useState({ start: 0, end: 0 })
  const syncSelection = (input: HTMLInputElement) =>
    setSelection({ start: input.selectionStart ?? 0, end: input.selectionEnd ?? 0 })

  return (
    <div className={styles.codeField}>
      <div
        aria-hidden='true'
        className={styles.codeSlots}
      >
        {Array.from({ length }, (_, index) => (
          <span
            key={index}
            data-selected={(index >= selection.start && index < selection.end) || undefined}
            data-caret={
              (selection.start === selection.end && index === Math.min(selection.start, length - 1)) || undefined
            }
            data-end={selection.start === length || undefined}
          >
            {value[index]}
          </span>
        ))}
      </div>
      <input
        {...inputProps}
        type='text'
        dir='ltr'
        inputMode='numeric'
        autoComplete='one-time-code'
        pattern='[0-9]{6}'
        required
        maxLength={length}
        value={value}
        onFocus={event => syncSelection(event.currentTarget)}
        onSelect={event => syncSelection(event.currentTarget)}
        onChange={event => {
          const input = event.currentTarget
          const digits = input.value.replace(/[^0-9]/g, '')
          if (digits !== input.value) {
            const offset = input.value.slice(0, input.selectionStart ?? 0).replace(/[^0-9]/g, '').length
            input.value = digits
            input.setSelectionRange(offset, offset)
          }
          onCodeChange(digits)
          syncSelection(input)
        }}
        onPaste={event => {
          if (inputProps.readOnly) {
            event.preventDefault()
            return
          }
          const pasted = event.clipboardData.getData('text')
          const digits = pasted.replace(/[^0-9]/g, '')
          if (digits === pasted) return
          event.preventDefault()
          const input = event.currentTarget
          const start = input.selectionStart ?? 0
          const end = input.selectionEnd ?? start
          const replacement = digits.slice(0, length - value.length + end - start)
          if (!replacement) return
          input.setRangeText(replacement, start, end, 'end')
          onCodeChange(input.value)
          syncSelection(input)
        }}
      />
    </div>
  )
}
