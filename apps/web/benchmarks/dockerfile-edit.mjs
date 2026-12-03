// Run against a local production web build with ENABLE_SKELETON_CONTRACT_ROUTE=1.
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from '@playwright/test'

const browser = await chromium.launch({ channel: process.env.BENCH_BROWSER_CHANNEL })
try {
  for (const [fileCount, references] of [
    [64, 2],
    [4000, 40],
    [20000, 160],
    [100000, 160]
  ]) {
    const page = await browser.newPage()
    await page.goto(
      new URL('/skeleton-contract-test?editor=builder-custom-missing', process.argv[2] ?? 'http://127.0.0.1:3001').href
    )
    const editor = page.locator('.monaco-editor').getByRole('textbox', { name: 'Dockerfile', exact: true })
    await editor.focus()
    await page.keyboard.press('ControlOrMeta+a')
    const copies = Array.from({ length: references }, (_, i) => `COPY overlay/${i}/ /out/${i}/`).join('\n')
    await page.keyboard.insertText(`FROM alpine\n${copies}\nCOPY final /out/`)
    const sourceRows = page.locator('[aria-label="Dockerfile context sources"] li')
    await sourceRows.filter({ hasText: 'final' }).waitFor()
    const connectMs = await page.locator('input[webkitdirectory]').evaluate(
      (input, workload) => {
        const files = Array.from({ length: workload.fileCount }, (_, i) => {
          const file = new File([], i + '.xml')
          const directory = i < workload.references ? 'overlay/' + i : 'unused'
          Object.defineProperty(file, 'webkitRelativePath', { value: 'project/' + directory + '/' + file.name })
          return file
        })
        Object.defineProperty(input, 'files', { value: files })
        const list = document.querySelector('[aria-label="Dockerfile context sources"]')
        return new Promise((resolve, reject) => {
          const start = performance.now()
          const observer = new MutationObserver(() => {
            if (!list.firstElementChild.textContent.includes('Uploads on build')) return
            list.getBoundingClientRect()
            clearTimeout(timeout)
            observer.disconnect()
            resolve(performance.now() - start)
          })
          observer.observe(list, { childList: true, subtree: true, characterData: true })
          const timeout = setTimeout(() => {
            observer.disconnect()
            reject(new Error('Folder was not connected'))
          }, 30000)
          input.dispatchEvent(new Event('change', { bubbles: true }))
        })
      },
      { fileCount, references }
    )
    const uploadRows = sourceRows.filter({ hasText: 'Uploads on build' })
    await uploadRows.first().waitFor()
    assert.equal(await uploadRows.count(), references)
    await editor.focus()
    await page.keyboard.press('ControlOrMeta+End')
    await page.keyboard.press('End')
    for (let i = 0; i < ' /out/'.length; i++) await page.keyboard.press('ArrowLeft')
    const samples = []
    for (let i = 0; i < 19; i++) {
      // Vary the typing interval so consecutive edits do not lock to a single display frame.
      await delay(73 + ((i * 17) % 47))
      const add = i % 2 === 0
      const path = add ? 'finalz' : 'final'
      // Start on the browser's keydown and stop once the updated source and error are laid out.
      await page.evaluate(expected => {
        document.addEventListener('keydown', () => performance.mark('dockerfile-key'), { capture: true, once: true })
        window.editMeasured = new Promise((resolve, reject) => {
          const sources = document.querySelector('[aria-label="Dockerfile context sources"]')
          const observer = new MutationObserver(() => {
            if (sources.lastElementChild?.querySelector('span')?.textContent !== expected) return
            const error = [...document.querySelectorAll('li')].find(
              item =>
                item.textContent.startsWith('Missing build context files:') && item.textContent.endsWith(expected + '.')
            )
            if (!error) return
            error.getBoundingClientRect()
            clearTimeout(timeout)
            observer.disconnect()
            resolve(performance.measure('dockerfile-edit', 'dockerfile-key').duration)
          })
          observer.observe(document.body, { childList: true, subtree: true, characterData: true })
          const timeout = setTimeout(() => {
            observer.disconnect()
            reject(new Error('Expected ' + expected + ', saw ' + sources.lastElementChild?.textContent))
          }, 30000)
        })
      }, path)
      await page.keyboard.press(add ? 'z' : 'Backspace')
      const elapsed = await page.evaluate(() => window.editMeasured)
      if (i >= 4) samples.push(elapsed)
    }
    process.stdout.write(
      JSON.stringify({ fileCount, references, connectMs, medianEditMs: samples.toSorted((a, b) => a - b)[7] }) + '\n'
    )
    await page.close()
  }
} finally {
  await browser.close()
}
