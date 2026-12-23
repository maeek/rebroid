import { fireEvent, render, screen } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { beforeEach, describe, expect, it } from 'vitest'
import { consoleHeightCookie, parseConsoleHeight } from './console-height'
import { ConsoleHeightProvider } from './console-height-provider'
import { ConsolePlayerSkeleton } from './console-player-skeleton'
import { consoleHeightKey, useConsoleHeight } from './console-preferences'

const Height = () => {
  const [height, setHeight] = useConsoleHeight()
  return <button onClick={() => setHeight(612.4)}>{height}</button>
}

const cookie = () => document.cookie.split('; ').find(item => item.startsWith(`${consoleHeightCookie}=`))

beforeEach(() => {
  window.localStorage.clear()
  document.cookie = `${consoleHeightCookie}=; Path=/; Max-Age=0`
})

describe('the console height a page loads with', () => {
  it('is in the skeleton that the server sends, within the limits of the window', () => {
    const page = renderToString(
      <ConsoleHeightProvider initialHeight={700}>
        <ConsolePlayerSkeleton />
      </ConsoleHeightProvider>
    )
    expect(page).toContain('height:clamp(240px, 700px, 100dvh - 56px)')
  })

  it('is told to the server when it changes', () => {
    render(<Height />)
    fireEvent.click(screen.getByRole('button'))
    expect(screen.getByRole('button')).toHaveTextContent('612')
    expect(cookie()).toBe(`${consoleHeightCookie}=612`)
  })

  it('is told to the server when the browser has one from before', () => {
    window.localStorage.setItem(consoleHeightKey, '640')
    render(
      <ConsoleHeightProvider initialHeight={null}>
        <Height />
      </ConsoleHeightProvider>
    )
    expect(screen.getByRole('button')).toHaveTextContent('640')
    expect(cookie()).toBe(`${consoleHeightCookie}=640`)
  })

  it('takes nothing from a cookie that holds no height', () => {
    for (const value of [undefined, null, '', 'tall', '-20', '0', 'Infinity'])
      expect(parseConsoleHeight(value)).toBeNull()
    expect(parseConsoleHeight('600.4')).toBe(600)
  })
})
