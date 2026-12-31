import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { orchestratorSocketPaths } from './dev-edge-rewrites.cjs'

const edgeConfig = ['nginx.conf.template', 'host-agents.conf']
  .map(name => readFileSync(path.resolve(__dirname, '../../../../deploy/edge', name), 'utf8'))
  .join('\n')

/** The upstream of the edge location that serves a rewrite source, exact or by prefix. */
const edgeUpstream = (source: string) => {
  const location = source.endsWith('/:path*') ? `^~ ${source.slice(0, -':path*'.length)}` : `= ${source}`
  const start = edgeConfig.indexOf(`location ${location} {`)
  if (start === -1) return null
  return /proxy_pass http:\/\/(\w+);/.exec(edgeConfig.slice(start, edgeConfig.indexOf('}', start)))?.[1] ?? null
}

describe('dev edge rewrites', () => {
  it.each(orchestratorSocketPaths)('routes %s where the edge does', (source: string) => {
    expect(edgeUpstream(source)).toBe('rebroid_orchestrator')
  })

  it('exposes none of the orchestrator API beyond the live stream', () => {
    const apiSources = orchestratorSocketPaths.filter((source: string) => source.startsWith('/api/'))
    expect(apiSources).toEqual(['/api/v1/events/ws'])
  })
})
