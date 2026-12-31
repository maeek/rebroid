import { readFileSync } from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'
import { featurePresentations } from '@/shared/capabilities'
import { docsHref } from './docs-links'

/** The anchors that GitHub gives the headings of a guide. */
const anchors = (page: string) =>
  readFileSync(path.join(import.meta.dirname, '../../../../../docs', `${page}.md`), 'utf8')
    .split('\n')
    .flatMap(line => /^#+ (.+)$/.exec(line)?.[1] ?? [])
    .map(heading =>
      heading
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s_-]/gu, '')
        .replaceAll(' ', '-')
    )

it('links to a section of a guide on GitHub', () => {
  expect(docsHref('egress-gateways')).toBe('https://github.com/maeek/rebroid/blob/main/docs/egress-gateways.md')
  expect(docsHref('deployment#containers')).toBe(
    'https://github.com/maeek/rebroid/blob/main/docs/deployment.md#containers'
  )
})

it.each(Object.entries(featurePresentations))('%s names a section that its guide has', (_key, { docs }) => {
  const [page, section] = docs.split('#')
  const found = anchors(page)
  expect(found.length).toBeGreaterThan(0)
  if (section) expect(found).toContain(section)
})
