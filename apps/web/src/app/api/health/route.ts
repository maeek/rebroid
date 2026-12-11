/** Liveness for the container healthcheck: answers without auth, the orchestrator, the database or user data. */
export const dynamic = 'force-dynamic'

export const GET = () => Response.json({ status: 'ok' }, { headers: { 'Cache-Control': 'no-store' } })
