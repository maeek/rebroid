import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { importersOf, sourceRoot } from '@/test/source-files'

describe('player libraries and the server bundle', () => {
  it.each([
    ['noVNC', /@novnc\/novnc/, 'console-screen.tsx'],
    ['IronRDP', /@devolutions\//, 'rdp-screen.tsx']
  ])('has %s imported by its screen alone', (_name, library, screen) => {
    expect(importersOf(library)).toEqual([`shared/ui/console-player/${screen}`])
  })

  it.each(['console-screen', 'rdp-screen'])('reaches %s only through a client-only dynamic import', screen => {
    expect(importersOf(new RegExp(`['"](?:\\./|.*/console-player/)${screen}['"]`))).toEqual([
      'shared/ui/console-player/console-screens.ts'
    ])
    const screens = readFileSync(path.join(sourceRoot, 'shared/ui/console-player/console-screens.ts'), 'utf8')
    expect(screens).toContain(`dynamic(() => import('./${screen}'), { ssr: false })`)
    expect(screens.split(`'./${screen}'`)).toHaveLength(2)
  })

  it('loads xterm.js on demand, and its screen like the others', () => {
    expect(importersOf(/['"]@xterm\/xterm['"]/)).toEqual(['shared/ui/terminal/terminal-session.ts'])
    expect(importersOf(/['"].*\/terminal-screen['"]/)).toEqual(['shared/ui/console-player/console-screens.ts'])
    const screens = readFileSync(path.join(sourceRoot, 'shared/ui/console-player/console-screens.ts'), 'utf8')
    expect(screens).toContain(`dynamic(() => import('../terminal/terminal-screen'), { ssr: false })`)
  })

  it('keeps the keyboard layout tables behind the same import', () => {
    expect(importersOf(/from '@rebroid\/rfb(?!\/update-rate)/).toSorted()).toEqual([
      'shared/ui/console-player/console-socket.test-support.ts',
      'shared/ui/console-player/console-text.ts'
    ])
    expect(importersOf(/['"]\.\/console-text['"]/)).toEqual(['shared/ui/console-player/console-screen.tsx'])
  })
})
