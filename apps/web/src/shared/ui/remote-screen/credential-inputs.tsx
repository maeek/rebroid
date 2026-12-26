'use client'

import type { ComponentProps } from 'react'
import { Input } from '@/components/ui/input'

/** A field for something that is no secret. */
export const PlainInput = (props: ComponentProps<'input'>) => (
  <Input
    autoComplete='off'
    autoCapitalize='off'
    autoCorrect='off'
    spellCheck={false}
    {...props}
  />
)

export const SecretInput = (props: ComponentProps<'input'>) => (
  <Input
    type='password'
    // Browsers fill in the account of Rebroid itself for `off`.
    autoComplete='new-password'
    {...props}
  />
)
