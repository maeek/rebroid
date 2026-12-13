'use client'

import { useRef } from 'react'
import { IconFileImport } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'

/** Picks a device definition file. */
export const DefinitionFileButton = ({
  disabled = false,
  pending,
  onFile
}: {
  disabled?: boolean
  pending: boolean
  onFile: (file: File) => void
}) => {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <input
        ref={input}
        type='file'
        accept='.yaml,.yml,application/yaml,text/yaml'
        className='hidden'
        aria-label='Device definition file'
        onChange={event => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) onFile(file)
        }}
      />
      <Button
        type='button'
        variant='outline'
        disabled={disabled || pending}
        onClick={() => input.current?.click()}
      >
        <IconFileImport aria-hidden />
        {pending ? 'Importing…' : 'Import from file'}
      </Button>
    </>
  )
}
