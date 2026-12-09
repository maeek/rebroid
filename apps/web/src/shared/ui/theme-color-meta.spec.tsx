import { render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ThemeColorMeta } from './theme-color-meta'

const mocks = vi.hoisted(() => ({ theme: undefined as string | undefined }))
vi.mock('next-themes', () => ({ useTheme: () => ({ resolvedTheme: mocks.theme }) }))

const added: HTMLMetaElement[] = []

const addMeta = (media: string) => {
  const meta = document.createElement('meta')
  meta.name = 'theme-color'
  meta.media = media
  meta.content = '#ffffff'
  document.head.append(meta)
  added.push(meta)
  return meta
}

describe('ThemeColorMeta', () => {
  afterEach(() => {
    added.splice(0).forEach(meta => meta.remove())
    document.body.style.backgroundColor = ''
  })

  it('sets every theme-color tag to the page background of the resolved theme', () => {
    const light = addMeta('(prefers-color-scheme: light)')
    const dark = addMeta('(prefers-color-scheme: dark)')
    document.body.style.backgroundColor = 'rgb(0, 0, 0)'
    mocks.theme = 'oled'

    render(<ThemeColorMeta />)

    expect(light.content).toBe('rgb(0, 0, 0)')
    expect(dark.content).toBe('rgb(0, 0, 0)')
  })

  it('leaves the server defaults alone until the theme resolves', () => {
    const light = addMeta('(prefers-color-scheme: light)')
    mocks.theme = undefined

    render(<ThemeColorMeta />)

    expect(light.content).toBe('#ffffff')
  })
})
