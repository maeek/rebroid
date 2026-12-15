import { createTranslator } from 'next-intl'
import { describe, expect, it } from 'vitest'
import { loadMessages } from '@/i18n/load-messages'
import { removeResourceCopy } from './runtime-remove-copy'

const t = createTranslator({ locale: 'en', messages: loadMessages('en'), namespace: 'platform' })

describe('removeResourceCopy', () => {
  it('names a single resource', () => {
    expect(removeResourceCopy(t, 'image', ['redroid:13'])).toEqual({
      title: 'Remove “redroid:13”?',
      confirmLabel: 'Remove image'
    })
  })

  it('counts several or no resources', () => {
    expect(removeResourceCopy(t, 'volume', ['a', 'b'])).toEqual({
      title: 'Remove 2 volumes?',
      confirmLabel: 'Remove volumes'
    })
    expect(removeResourceCopy(t, 'network', [])).toEqual({
      title: 'Remove 0 networks?',
      confirmLabel: 'Remove networks'
    })
  })
})
