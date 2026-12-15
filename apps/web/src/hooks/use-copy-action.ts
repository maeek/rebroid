'use client'

import { copyText } from '@/lib/clipboard'
import { toast } from './use-toast'

/** Copies text and reports the outcome in a toast with the caller's titles. */
export const useCopyAction = ({ success, failure }: { success: string; failure: string }) => {
  return async (text: string | Promise<string>) => {
    try {
      await copyText(text)
      toast({ title: success })
    } catch {
      toast({ title: failure, variant: 'danger' })
    }
  }
}
