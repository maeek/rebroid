import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { devEdgeRewrites, orchestratorSocketPaths } from './dev-edge-rewrites.cjs'

const edgeConfig = readFileSync(path.resolve(__dirname, '../../../../deploy/edge/nginx.conf.template'), 'utf8')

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

  it('sends each path to the same path on the orchestrator', () => {
    expect(devEdgeRewrites('http://orchestrator.test:4100/')).toContainEqual({
      source: '/api/v1/virtual-machines/events/ws',
      destination: 'http://orchestrator.test:4100/api/v1/virtual-machines/events/ws'
    })
    expect(devEdgeRewrites()).toContainEqual({
      source: '/console/vm/sessions/:path*',
      destination: 'http://localhost:4100/console/vm/sessions/:path*'
    })
  })

  it('exposes none of the orchestrator API beyond the two event streams', () => {
    const apiSources = orchestratorSocketPaths.filter((source: string) => source.startsWith('/api/'))
    expect(apiSources).toEqual(['/api/v1/automations/runs/events/ws', '/api/v1/virtual-machines/events/ws'])
  })
})
