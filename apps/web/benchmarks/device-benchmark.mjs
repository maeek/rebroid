// Pass the apps/web directory of a production build. Uses a disposable DB and a loopback orchestrator fixture.
/* eslint testing-library/prefer-screen-queries: "off" -- Playwright queries the actual browser page. */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve as resolvePath } from 'node:path'
import { createInterface } from 'node:readline'
import { chromium } from '@playwright/test'
// eslint-disable-next-line import/extensions -- Node runs this TypeScript fixture directly.
import { applicationPreview } from '../src/shared/testing/application-preview.ts'

/** The Docker hosts of an orchestrator without host agents. */
export const dockerHosts = JSON.stringify([
  {
    id: 'local',
    name: 'This host',
    isLocal: true,
    state: 'connected',
    reason: null,
    since: null,
    engine: { serverVersion: '29.0.0', operatingSystem: 'Linux', architecture: 'aarch64' }
  }
])

export async function withDeviceBenchmark({ appOverrides, respond }, measure) {
  const cwd = resolvePath(process.argv[2] ?? 'apps/web')
  const directory = await mkdtemp(join(tmpdir(), 'rebroid-files-navigation-db-'))
  const app = {
    ...applicationPreview,
    id: randomUUID(),
    ownerUserId: 'admin',
    status: { ...applicationPreview.status, currentStatus: 'running', lifecycleStage: 'running' },
    ...appOverrides
  }
  const device = '/api/v1/devices/' + app.id
  const upstream = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost')
    res.setHeader('content-type', 'application/json')
    const data = await respond?.(url, device, res)
    if (data !== undefined) return res.end(data)
    if (url.pathname === device) return res.end(JSON.stringify(app))
    if (url.pathname === device + '/detail') return res.end(JSON.stringify({ app }))
    if (url.pathname === '/api/v1/features') return res.end('{"revision":1,"features":[]}')
    if (url.pathname === '/api/v1/settings') return res.end('{}')
    if (url.pathname === '/api/v1/devices/navigation') return res.end('[]')
    res.writeHead(404).end('{}')
  })
  upstream.listen(0, '127.0.0.1')
  await once(upstream, 'listening')
  const origin = 'http://127.0.0.1:' + (process.env.BENCH_WEB_PORT ?? '34827')
  const password = randomUUID()
  const web = spawn(
    process.execPath,
    ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', new URL(origin).port],
    {
      cwd,
      env: {
        ...process.env,
        NEXTAUTH_URL: origin,
        NEXTAUTH_SECRET: randomUUID(),
        INITIAL_ADMIN_PASSWORD: password,
        WEB_DATABASE_PATH: join(directory, 'web.sqlite'),
        WEB_DEVICE_ICONS_PATH: join(directory, 'icons'),
        ORCHESTRATOR_API_URL: 'http://127.0.0.1:' + upstream.address().port
      },
      stdio: ['ignore', 'pipe', 'pipe']
    }
  )
  const stopped = once(web, 'exit')
  web.stderr.on('data', data => {
    if (process.env.BENCH_DEBUG) process.stderr.write(data)
  })
  let browser
  try {
    let ready = false
    for await (const line of createInterface({ input: web.stdout })) {
      if (/Ready in/.test(line)) {
        ready = true
        break
      }
    }
    assert.ok(ready, 'Production web server did not start')
    browser = await chromium.launch({ channel: process.env.BENCH_BROWSER_CHANNEL })
    const context = await browser.newContext({ baseURL: origin, viewport: { width: 1440, height: 900 } })
    const { csrfToken } = await (await context.request.get('/api/auth/csrf')).json()
    await context.request.post('/api/auth/callback/credentials', {
      form: { csrfToken, username: 'admin', password, json: 'true' }
    })
    const setup = await context.newPage()
    await setup.goto('/setup/password')
    await setup.locator('#current-password').fill(password)
    const nextPassword = randomUUID()
    await setup.locator('#new-password').fill(nextPassword)
    await setup.locator('#confirm-password').fill(nextPassword)
    await setup.getByRole('button', { name: 'Update password' }).click()
    await setup.waitForURL(url => !url.pathname.includes('/setup/password'))
    const signedIn = await context.storageState()
    await context.close()

    await measure({ app, browser, origin, signedIn, databasePath: join(directory, 'web.sqlite') })
  } finally {
    await browser?.close()
    web.kill()
    await stopped
    upstream.closeAllConnections()
    await new Promise(resolve => upstream.close(resolve))
    await rm(directory, { recursive: true, force: true })
  }
}
