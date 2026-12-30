'use client'

import { useRef, type ComponentProps } from 'react'
import { IconFileImport } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'

/** Picks one file. The same file can be picked again, such as after it was corrected. */
export const PickFileButton = ({
  accept,
  inputLabel,
  label,
  pendingLabel,
  pending = false,
  disabled = false,
  variant = 'outline',
  size,
  onFile
}: {
  /** The endings and types that the file dialog offers. */
  accept: string
  /** Names the file input for assistive technology. */
  inputLabel: string
  label: string
  pendingLabel: string
  pending?: boolean
  disabled?: boolean
  onFile: (file: File) => void
} & Pick<ComponentProps<typeof Button>, 'variant' | 'size'>) => {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <input
        ref={input}
        type='file'
        accept={accept}
        className='hidden'
        aria-label={inputLabel}
        onChange={event => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) onFile(file)
        }}
      />
      <Button
        type='button'
        variant={variant}
        size={size}
        disabled={disabled || pending}
        onClick={() => input.current?.click()}
      >
        <IconFileImport aria-hidden />
        {pending ? pendingLabel : label}
      </Button>
    </>
  )
}
