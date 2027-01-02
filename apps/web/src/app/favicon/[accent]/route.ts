import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { accentColorPresets, defaultAccentColor } from '@/shared/model/theme/accent-color'
import { themeAccent } from '@/shared/model/theme/app-themes'

// Rendered per request rather than prerendered: Next.js would otherwise write its
// prerender cache under .next/server, which the production image keeps read-only.
let iconSource: Promise<string> | undefined
const readIcon = () =>
  (iconSource ??= readFile(join(process.cwd(), 'public', 'rebroid-icon.svg'), 'utf8').catch((error: unknown) => {
    iconSource = undefined
    throw error
  }))

export const GET = async (_request: Request, { params }: { params: Promise<{ accent: string }> }) => {
  const { accent } = await params
  const swatch = accentColorPresets.find(({ id }) => id === accent)?.swatch ?? themeAccent(accent)
  if (!swatch) return new Response(null, { status: 404 })

  const [hue] = swatch.split(' ')
  const colors = [
    `--icon-light: hsl(${hue} 86% 74%)`,
    `--icon-accent: hsl(${swatch})`,
    `--icon-cursor: hsl(${hue} 91% 80%)`,
    `--icon-ink: hsl(${hue} 29% 7%)`
  ].join('; ')

  const svg = await readIcon()
  const icon = accent === defaultAccentColor ? svg : svg.replace('<svg ', `<svg style="${colors}" `)
  return new Response(icon, {
    headers: { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=86400' }
  })
}
