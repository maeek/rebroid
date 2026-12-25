// The WebSocket paths the edge hands to the orchestrator (`deploy/edge/nginx.conf.template`). `next dev` runs
// without the edge, so it proxies them itself. Left unrouted, the dev server never answers the upgrade, and
// Firefox, which connects one WebSocket per host at a time, holds every other socket behind it, hot reload's
// included, so pages stop becoming interactive.
//
// Next's proxy replaces the Host header, which the edge preserves, and passes the browser's in `x-forwarded-host`. In
// development the orchestrator compares that one with the Origin of a console or terminal.
const orchestratorSocketPaths = [
  '/api/v1/events/ws',
  '/console/remote/sessions/:path*',
  '/console/vm/sessions/:path*',
  '/host-agents/connect',
  '/terminal/docker/containers/:path*'
]

const devEdgeRewrites = (orchestratorUrl = 'http://localhost:4100') => {
  const target = orchestratorUrl.replace(/\/+$/, '')
  return orchestratorSocketPaths.map(source => ({ source, destination: `${target}${source}` }))
}

module.exports = { devEdgeRewrites, orchestratorSocketPaths }
