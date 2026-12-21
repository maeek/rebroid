// The WebSocket paths the edge hands to the orchestrator (`deploy/edge/nginx.conf.template`). `next dev` runs
// without the edge, so it proxies them itself. Left unrouted, the dev server never answers the upgrade, and
// Firefox, which connects one WebSocket per host at a time, holds every other socket behind it, hot reload's
// included, so pages stop becoming interactive.
//
// The event streams work through this proxy. Consoles and terminals are refused at once: the orchestrator
// compares the browser's Origin with the Host header, which the edge preserves and Next's proxy replaces.
const orchestratorSocketPaths = [
  '/api/v1/automations/runs/events/ws',
  '/api/v1/virtual-machines/events/ws',
  '/console/vm/sessions/:path*',
  '/terminal/docker/containers/:path*'
]

const devEdgeRewrites = (orchestratorUrl = 'http://localhost:4100') => {
  const target = orchestratorUrl.replace(/\/+$/, '')
  return orchestratorSocketPaths.map(source => ({ source, destination: `${target}${source}` }))
}

module.exports = { devEdgeRewrites, orchestratorSocketPaths }
