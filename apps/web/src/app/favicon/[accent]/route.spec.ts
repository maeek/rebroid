import { expect, it } from 'vitest'
import { defaultAccentColor } from '@/shared/model/theme/accent-color'
import { GET } from './route'

const request = (accent: string) =>
  GET(new Request(`https://localhost/favicon/${accent}`), { params: Promise.resolve({ accent }) })

it('serves the icon tinted with the accent and lets browsers cache it', async () => {
  const response = await request('blue')
  expect(response.status).toBe(200)
  expect(response.headers.get('content-type')).toBe('image/svg+xml')
  expect(response.headers.get('cache-control')).toBe('public, max-age=86400')
  await expect(response.text()).resolves.toContain('<svg style="--icon-light: hsl(206 86% 74%)')
})

it('serves the default accent untouched', async () => {
  const response = await request(defaultAccentColor)
  expect(await response.text()).not.toContain('<svg style=')
})

it('rejects unknown accents', async () => {
  expect((await request('unknown')).status).toBe(404)
})
