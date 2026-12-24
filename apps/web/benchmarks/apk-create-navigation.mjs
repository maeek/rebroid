// Build apps/orchestrator and apps/web, then run with Node 26 and the path to the built apps/web.
// BENCH_OPERATION=picker measures Choose APK through selection on the create form.
/* eslint testing-library/prefer-screen-queries: "off" -- Playwright queries the rendered browser page. */
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve as resolvePath } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { dockerHosts, withDeviceBenchmark } from './device-benchmark.mjs'

const requireBuilt = createRequire(
  resolvePath(process.env.BENCH_ORCHESTRATOR_DIST ?? 'apps/orchestrator/dist', 'src/index.js')
)
const { SerializedSqliteDataSource } = requireBuilt('./database/serialized-sqlite-data-source')
const { InitializeSqliteSchema1800000009000 } = requireBuilt(
  './database/migrations/1800000009000-initialize-sqlite-schema'
)
const { UploadedApk } = requireBuilt('./apk/entities/uploaded-apk.entity')
const { ApkBlockRule } = requireBuilt('./apk/entities/apk-block-rule.entity')
const { UploadedApksRepository } = requireBuilt('./apk/persistence/uploaded-apks.repository')
const { ApkBlockRulesRepository } = requireBuilt('./apk/persistence/apk-block-rules.repository')
const { ApkBlockPolicyService } = requireBuilt('./apk/services/apk-block-policy.service')
const { ApkCatalogService } = requireBuilt('./apk/services/apk-catalog.service')
const { ApkController } = requireBuilt('./apk/controllers/apk.controller')

const target = '00000000-0000-4000-8000-000000000001'
const image = 'local/redroid-gapps:14'
const query = new URLSearchParams({ image, apk: target })
const icon =
  'data:image/png;base64,' +
  (await readFile(new URL('../public/rebroid-icon-192.png', import.meta.url))).toString('base64')
const directory = await mkdtemp(join(tmpdir(), 'rebroid-bench-apks-'))
const db = new SerializedSqliteDataSource({
  type: 'better-sqlite3',
  database: join(directory, 'catalog.sqlite'),
  entities: [UploadedApk, ApkBlockRule],
  migrations: [InitializeSqliteSchema1800000009000],
  migrationsRun: true
})
const healthy = { ok: true, status: 'healthy', message: 'Available' }
const services = Object.fromEntries(
  ['orchestrator', 'docker', 'runtime', 'display', 'firewall', 'ocr'].map(key => [key, healthy])
)
const job = {
  id: target,
  buildKind: 'redroid_gapps_patch',
  phase: 'succeeded',
  status: 'succeeded',
  targetImage: image,
  logTail: ''
}
const preset = {
  androidVersion: '14',
  baseImage: 'redroid/redroid:14.0.0-latest',
  sourceBranch: 'upsilon',
  defaultTargetImage: image
}
function observe() {
  let lcp
  const observer = new PerformanceObserver(list => {
    lcp = list.getEntries().at(-1)?.startTime
  })
  observer.observe({ type: 'largest-contentful-paint', buffered: true })
  window.readLcp = () => observer.takeRecords().at(-1)?.startTime ?? lcp
  document.addEventListener(
    'click',
    event => {
      if (event.target.closest('a')?.pathname === '/machines/new/android') window.createClick = event.timeStamp
    },
    true
  )
}

try {
  await db.initialize()
  const policy = new ApkBlockPolicyService(new ApkBlockRulesRepository(db.getRepository(ApkBlockRule)))
  const catalog = new ApkCatalogService(
    new UploadedApksRepository(db.getRepository(UploadedApk)),
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    policy
  )
  const controller = new ApkController(catalog)
  let queries = 0
  db.logger.logQuery = () => {
    queries++
  }
  let read
  async function respond(url, device, res) {
    if (url.pathname.startsWith('/api/v1/apk-uploads')) {
      const owner = { ownerUserId: url.searchParams.get('ownerUserId') }
      assert.equal(owner.ownerUserId, 'admin')
      const start = performance.now()
      const before = queries
      try {
        let data
        if (url.pathname.endsWith('/choices')) data = await controller.choices(owner)
        else if (url.pathname.endsWith('/apk-uploads')) data = await controller.list(owner)
        else data = await controller.selection(url.pathname.split('/').at(-1), owner)
        const body = JSON.stringify(data)
        read = { queries: queries - before, bytes: Buffer.byteLength(body), ms: performance.now() - start }
        return body
      } catch (error) {
        res.statusCode = error.getStatus?.() ?? 500
        return JSON.stringify({ message: error.message })
      }
    }
    switch (url.pathname) {
      case '/api/v1/features':
        return JSON.stringify({
          revision: 1,
          features: [{ key: 'feature.image-builder', enabled: true, supported: true, effective: true }]
        })
      case '/api/v1/diagnostics/summary':
        return JSON.stringify({ ok: true, docker: true, runtime: true, display: true, services })
      case '/api/v1/platform/container-images/builds/latest':
        return JSON.stringify({ job })
      case '/api/v1/platform/container-images/gapps-presets':
        return JSON.stringify({ presets: [preset], resources: { canBuild: true, messages: [] } })
      case '/api/v1/platform/docker/hosts':
        return dockerHosts
      case '/api/v1/platform/docker/hosts/local/images':
        return '[]'
      default:
        return undefined
    }
  }
  await withDeviceBenchmark({ respond }, async ({ browser, origin, signedIn }) => {
    const native = db.driver.databaseConnection
    const insert = native.prepare(`INSERT INTO uploaded_apks
      (id,ownerUserId,originalName,sha256,sizeBytes,filePath,extractedIconDataUrl,displayName,packageName)
      VALUES (?,'admin',?,?,1048576,'fixture.apk',?,?,?)`)
    // Exercise both public consumers on the same tiny catalog before collecting timings.
    const unavailable = [2, 3, 4, 5].map(i => target.slice(0, -1) + i)
    for (const [i, id] of unavailable.slice(0, 3).entries()) {
      insert.run(id, 'excluded.apk', String(i), null, 'Excluded', 'com.excluded.app' + i)
    }
    native.prepare("UPDATE uploaded_apks SET ownerUserId = 'other' WHERE id = ?").run(unavailable[0])
    const block = native.prepare(
      "INSERT INTO apk_block_rules (scope, value, reason, originalName) VALUES (?, ?, 'test', 'excluded.apk')"
    )
    block.run('sha256', '1')
    block.run('package', 'com.excluded.app2')
    const checks = await browser.newContext({ baseURL: origin, storageState: signedIn })
    try {
      const choices = await checks.request.get('/api/bff/apks')
      assert.equal(choices.status(), 200)
      assert.deepEqual((await choices.json()).data, [])
      const page = await checks.newPage()
      for (const id of unavailable) {
        await page.goto('/machines/new/android?apk=' + id)
        const name = page.getByRole('textbox', { name: /^Name/ })
        assert.equal(await name.inputValue(), '')
        const response = await checks.request.get('/api/bff/apks?id=' + id)
        assert.equal(response.status(), 409)
        assert.match(await response.text(), /This APK is unavailable/)
      }
    } finally {
      await checks.close()
    }
    native.exec('DELETE FROM apk_block_rules')
    for (const uploads of (process.env.BENCH_SIZES ?? '12,500,5000').split(',').map(Number)) {
      native.transaction(() => {
        native.exec('DELETE FROM uploaded_apks')
        for (let i = 1; i <= uploads; i++) {
          insert.run(
            '00000000-0000-4000-8000-' + String(i).padStart(12, '0'),
            'app-' + i + '.apk',
            i.toString(16).padStart(64, '0'),
            i % 4 === 1 ? icon : null,
            'Benchmark app ' + i,
            'com.benchmark.app' + i
          )
        }
      })()
      if (process.env.BENCH_OPERATION === 'picker') {
        block.run('sha256', 'absent')
        block.run('package', 'com.blocked.app')
        const samples = []
        for (let run = 0; run <= Number(process.env.BENCH_RUNS ?? 5); run++) {
          const context = await browser.newContext({
            baseURL: origin,
            storageState: signedIn,
            viewport: { width: 1440, height: 900 }
          })
          try {
            const page = await context.newPage()
            await page.goto('/machines/new/android')
            const open = page.getByRole('button', { name: 'Choose APK' })
            await open.waitFor()
            await page.evaluate(() =>
              document.addEventListener(
                'click',
                e => {
                  if (e.target.closest('button')?.textContent.trim() === 'Choose APK') window.pickerStart = e.timeStamp
                },
                true
              )
            )
            await open.click()
            const input = page.getByPlaceholder('Search APKs')
            await input.fill('app-1.apk')
            const listRead = read
            const option = page.getByRole('option', { name: /Benchmark app 1 app-1/ })
            await option.waitFor()
            const searchable = await page.evaluate(() => performance.now() - window.pickerStart)
            await option.click()
            await page.getByRole('button', { name: 'Use APK' }).click()
            await page.waitForFunction(
              () => document.querySelector('input[minlength="2"]')?.value === 'Benchmark app 1'
            )
            await page.getByText('app-1.apk', { exact: true }).first().waitFor()
            const ms = await page.evaluate(async () => {
              await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
              return performance.now() - window.pickerStart
            })
            assert.ok(ms > 0)
            const bff = await page.evaluate(
              () => performance.getEntriesByName(location.origin + '/api/bff/apks').at(-1).duration
            )
            if (run) samples.push({ ms, searchable, bff, listRead })
          } finally {
            await context.close()
          }
        }
        process.stdout.write(JSON.stringify({ uploads, samples }) + '\n')
        native.exec('DELETE FROM apk_block_rules')
        continue
      }
      const samples = { clickToEdit: [], coldToEdit: [], coldLcp: [], catalogMs: [] }
      for (let run = 0; run <= Number(process.env.BENCH_RUNS ?? 5); run++) {
        for (const mode of ['click', 'cold', 'lcp']) {
          const context = await browser.newContext({
            baseURL: origin,
            viewport: { width: 1440, height: 900 },
            storageState: signedIn
          })
          try {
            read = undefined
            const page = await context.newPage()
            await page.addInitScript(observe)
            await page.goto(
              mode === 'click' ? '/admin/docker/images/build?apk=' + target : '/machines/new/android?' + query,
              {
                waitUntil: 'domcontentloaded'
              }
            )
            if (mode === 'click') {
              const link = page.locator('a[href="/machines/new/android?' + query + '"]')
              await link.click()
            }
            const name = page.getByRole('textbox', { name: /^Name/ })
            await page.waitForFunction(
              () => document.querySelector('input[minlength="2"]')?.value === 'Benchmark app 1'
            )
            assert.equal(await name.inputValue(), 'Benchmark app 1')
            await page.getByText('app-1.apk', { exact: true }).first().waitFor()
            assert.ok(read)
            if (mode === 'lcp') {
              await page.evaluate(() => document.fonts.ready.then(() => undefined))
              await delay(500)
              const value = await page.evaluate(() => window.readLcp())
              assert.ok(value > 0)
              if (run) samples.coldLcp.push(value)
            } else {
              await name.fill('X')
              await page.waitForFunction(
                () => document.querySelector('input[minlength="2"]')?.getAttribute('aria-invalid') === 'true'
              )
              assert.ok(
                await page.getByText('Enter a name with at least 2 characters.', { exact: true }).first().isVisible()
              )
              assert.equal(await name.getAttribute('aria-invalid'), 'true')
              const value = await page.evaluate(async clicked => {
                await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
                return performance.now() - (clicked ? window.createClick : 0)
              }, mode === 'click')
              assert.ok(value > 0)
              if (run) samples[mode === 'click' ? 'clickToEdit' : 'coldToEdit'].push(value)
            }
            if (run) samples.catalogMs.push(read.ms)
          } finally {
            await context.close()
          }
        }
      }
      const median = Object.fromEntries(
        Object.entries(samples).map(([k, values]) => [
          k,
          values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]
        ])
      )
      process.stdout.write(
        JSON.stringify({ uploads, queries: read.queries, bytes: read.bytes, median, samples }) + '\n'
      )
    }
  })
} finally {
  if (db.isInitialized) await db.destroy()
  await rm(directory, { recursive: true, force: true })
}
