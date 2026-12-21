import { existsSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { workspaceSourceAliases } from './workspace-source-aliases.cjs'

const appDir = path.resolve(__dirname, '../..')
const aliases: Record<string, string> = workspaceSourceAliases(appDir)

describe('workspace source aliases', () => {
  it('maps runtime workspace packages to their TypeScript source', () => {
    expect(aliases['@rebroid/core/automation/*']).toBe('../../packages/core/src/automation/*.ts')
    expect(aliases['@rebroid/core/firewall/policy']).toBe('../../packages/core/src/firewall/policy.ts')
  })

  it('leaves blocked subpaths, packages without a source condition and dev dependencies unaliased', () => {
    const requests = Object.keys(aliases)
    expect(requests).not.toContain('@rebroid/core/android/command-line')
    expect(requests.some(request => request.endsWith('.spec'))).toBe(false)
    expect(requests.some(request => request.startsWith('@rebroid/orchestrator-contracts'))).toBe(false)
    expect(requests.some(request => request.startsWith('@rebroid/rfb'))).toBe(false)
  })

  it('points every exact alias at a file that exists', () => {
    for (const target of Object.values(aliases).filter(target => !target.includes('*'))) {
      expect(existsSync(path.resolve(appDir, target))).toBe(true)
    }
  })
})
