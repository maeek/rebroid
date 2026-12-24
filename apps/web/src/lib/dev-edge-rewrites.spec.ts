import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { createServer, request, type IncomingMessage, type Server } from 'node:http'
import path from 'node:path'
import { proxyRequest } from 'next/dist/server/lib/router-utils/proxy-request'
import { describe, expect, it } from 'vitest'
import { devEdgeRewrites, orchestratorSocketPaths } from './dev-edge-rewrites.cjs'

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

  it('sends each path to the same path on the orchestrator', () => {
    expect(devEdgeRewrites('http://orchestrator.test:4100/')).toContainEqual({
      source: '/api/v1/events/ws',
      destination: 'http://orchestrator.test:4100/api/v1/events/ws'
    })
    expect(devEdgeRewrites()).toContainEqual({
      source: '/console/vm/sessions/:path*',
      destination: 'http://localhost:4100/console/vm/sessions/:path*'
    })
  })

  it("passes the browser's host on to the orchestrator, which compares it with the Origin", async () => {
    const listen = async (server: Server) => {
      await once(server.listen(0, '127.0.0.1'), 'listening')
      const address = server.address()
      return typeof address === 'object' ? address?.port : undefined
    }
    const orchestrator = createServer()
    const upgraded = once(orchestrator, 'upgrade')
    const target = {
      protocol: 'http:',
      hostname: '127.0.0.1',
      port: await listen(orchestrator),
      pathname: '/console/vm/sessions/1',
      query: {}
    }
    const dev = createServer()
    dev.on('upgrade', (incoming, socket, head) => {
      void proxyRequest(incoming, socket as never, target as never, head)
    })
    const browser = request({
      port: await listen(dev),
      host: '127.0.0.1',
      headers: { host: 'rebroid.test:3000', connection: 'Upgrade', upgrade: 'websocket' }
    })
    browser.on('error', () => {})
    browser.end()

    const [{ headers }, socket] = (await upgraded) as [IncomingMessage, IncomingMessage['socket']]
    expect(headers['x-forwarded-host']).toBe('rebroid.test:3000')
    expect(headers.host).not.toBe('rebroid.test:3000')
    socket.destroy()
    browser.destroy()
    dev.close()
    orchestrator.close()
  })

  it('exposes none of the orchestrator API beyond the live stream', () => {
    const apiSources = orchestratorSocketPaths.filter((source: string) => source.startsWith('/api/'))
    expect(apiSources).toEqual(['/api/v1/events/ws'])
  })
})
