import { readFileSync } from 'fs'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { appThemeNames, themeAccent } from '@/shared/model/theme/app-themes'

type HslTuple = [number, number, number]
type RgbTuple = [number, number, number]

const globalsCss = readFileSync(join(__dirname, '../../app/globals.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

const parseRawScope = (selector: string) => {
  const blockPattern = /([^{}]+)\{([^{}]*?)\}/g
  const matchingBlocks = [...globalsCss.matchAll(blockPattern)].filter(block =>
    block[1]
      .split(',')
      .map(value => value.trim())
      .includes(selector)
  )

  if (matchingBlocks.length === 0) {
    throw new Error(`Missing ${selector} theme scope`)
  }

  const rawTokens = new Map<string, string>()
  for (const block of matchingBlocks) {
    const declarationPattern = /--([a-z0-9-]+):\s*([^;]+);/g
    for (const declaration of block[2].matchAll(declarationPattern)) {
      rawTokens.set(declaration[1], declaration[2].trim())
    }
  }

  return rawTokens
}

const parseScope = (...selectors: string[]) => {
  const rawTokens = new Map<string, string>()
  for (const selector of selectors) {
    for (const [token, value] of parseRawScope(selector)) {
      rawTokens.set(token, value)
    }
  }

  const resolveToken = (token: string, seen = new Set<string>()): HslTuple => {
    const value = rawTokens.get(token)
    if (!value) {
      throw new Error(`Missing theme token --${token}`)
    }

    const tupleMatch = value.match(/^([0-9.]+)\s+([0-9.]+)%\s+([0-9.]+)%$/)
    if (tupleMatch) {
      return [Number(tupleMatch[1]), Number(tupleMatch[2]), Number(tupleMatch[3])]
    }

    const aliasMatch = value.match(/^var\(--([a-z0-9-]+)\)$/)
    if (aliasMatch) {
      if (seen.has(aliasMatch[1])) {
        throw new Error(`Circular theme token reference --${token}`)
      }
      seen.add(aliasMatch[1])
      return resolveToken(aliasMatch[1], seen)
    }

    throw new Error(`Unsupported theme token value --${token}: ${value}`)
  }

  const tokens = new Map<string, HslTuple>()
  for (const token of rawTokens.keys()) {
    try {
      tokens.set(token, resolveToken(token))
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('Unsupported theme token value')) {
        continue
      }
      throw error
    }
  }

  return tokens
}

const hslToRgb = ([h, s, l]: HslTuple): RgbTuple => {
  const saturation = s / 100
  const lightness = l / 100
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation
  const x = chroma * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = lightness - chroma / 2
  let r = 0
  let g = 0
  let b = 0

  if (h < 60) {
    r = chroma
    g = x
  } else if (h < 120) {
    r = x
    g = chroma
  } else if (h < 180) {
    g = chroma
    b = x
  } else if (h < 240) {
    g = x
    b = chroma
  } else if (h < 300) {
    r = x
    b = chroma
  } else {
    r = chroma
    b = x
  }

  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)]
}

const relativeLuminance = (rgb: RgbTuple) =>
  rgb
    .map(channel => {
      const value = channel / 255
      return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
    })
    .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0)

const contrastRatio = (foreground: HslTuple, background: HslTuple) => {
  const foregroundLuminance = relativeLuminance(hslToRgb(foreground))
  const backgroundLuminance = relativeLuminance(hslToRgb(background))
  const lighter = Math.max(foregroundLuminance, backgroundLuminance)
  const darker = Math.min(foregroundLuminance, backgroundLuminance)

  return (lighter + 0.05) / (darker + 0.05)
}

const contrastRatioRgb = (foreground: HslTuple, background: RgbTuple) => {
  const foregroundLuminance = relativeLuminance(hslToRgb(foreground))
  const backgroundLuminance = relativeLuminance(background)
  const lighter = Math.max(foregroundLuminance, backgroundLuminance)
  const darker = Math.min(foregroundLuminance, backgroundLuminance)

  return (lighter + 0.05) / (darker + 0.05)
}

const blendHslOverHsl = (foreground: HslTuple, background: HslTuple, alpha: number): RgbTuple => {
  const foregroundRgb = hslToRgb(foreground)
  const backgroundRgb = hslToRgb(background)

  return foregroundRgb.map((value, index) => Math.round(value * alpha + backgroundRgb[index] * (1 - alpha))) as RgbTuple
}

const requireToken = (tokens: Map<string, HslTuple>, token: string) => {
  const value = tokens.get(token)
  if (!value) {
    throw new Error(`Missing theme token --${token}`)
  }
  return value
}

describe('theme contrast tokens', () => {
  const themeModes = appThemeNames.map(theme => [theme, parseScope(`.${theme}`)] as const)

  const themeSelectors = [
    ['light', '.light'],
    ['dark', '.dark'],
    ['oled', '.oled']
  ] as const

  const accentColorIds = ['blue', 'cyan', 'purple', 'pink', 'red', 'amber'] as const

  const accentThemeModes: Array<[string, Map<string, HslTuple>]> = themeSelectors.flatMap(([mode, selector]) =>
    accentColorIds.map(
      accentColor =>
        [`${mode} ${accentColor}`, parseScope(selector, `${selector}[data-accent='${accentColor}']`)] as [
          string,
          Map<string, HslTuple>
        ]
    )
  )

  const textPairs = [
    ['foreground', 'background'],
    ['foreground-muted', 'background'],
    ['foreground-subtle', 'background'],
    ['foreground', 'surface'],
    ['foreground', 'surface-panel'],
    ['foreground', 'surface-band'],
    ['foreground', 'surface-elevated'],
    ['foreground', 'surface-floating-control'],
    ['foreground-muted', 'surface-floating-control'],
    ['primary', 'surface-floating-control'],
    ['foreground', 'surface-menu'],
    ['foreground-muted', 'surface-menu'],
    ['foreground', 'surface-dialog'],
    ['foreground-muted', 'surface-dialog'],
    ['foreground', 'control'],
    ['foreground-muted', 'control'],
    ['foreground-muted', 'surface-editor'],
    ['primary', 'surface-editor'],
    ['primary', 'control'],
    ['primary-foreground', 'primary'],
    ['accent-foreground', 'accent'],
    ['info-foreground', 'info'],
    ['danger-foreground', 'danger'],
    ['success-foreground', 'success'],
    ['warning-foreground', 'warning']
  ] as const

  const boundaryPairs = [
    ['control-border-strong', 'control'],
    ['ring', 'background']
  ] as const

  it.each(appThemeNames.filter(themeAccent))('%s sets the accent that the favicon and the swatches show', theme => {
    const accent = parseRawScope(`.${theme}[data-accent]`).get('primary')
    expect(accent).toBe(themeAccent(theme))
  })

  it.each(themeModes)('%s text pairs meet 4.5:1', (_mode, tokens) => {
    for (const [foreground, background] of textPairs) {
      expect(
        contrastRatio(requireToken(tokens, foreground), requireToken(tokens, background)),
        `${foreground} on ${background}`
      ).toBeGreaterThanOrEqual(4.5)
    }
  })

  it.each(themeModes)('%s control boundaries meet 3:1', (_mode, tokens) => {
    for (const [foreground, background] of boundaryPairs) {
      expect(contrastRatio(requireToken(tokens, foreground), requireToken(tokens, background))).toBeGreaterThanOrEqual(
        3
      )
    }
  })

  it.each(themeModes)('%s metric colors meet 3:1 on what a graph stands on', (_mode, tokens) => {
    const metrics = [...tokens.keys()].filter(token => token.startsWith('metric-'))
    expect(metrics).toHaveLength(7)
    for (const metric of metrics) {
      for (const surface of ['background', 'surface-panel', 'surface-editor']) {
        expect(
          contrastRatio(requireToken(tokens, metric), requireToken(tokens, surface)),
          `${metric} on ${surface}`
        ).toBeGreaterThanOrEqual(3)
      }
    }
  })

  it.each([...themeModes, ...accentThemeModes])('%s edge of a chosen control meets 3:1', (_label, tokens) => {
    // `chosenSurfaceClassName` draws its 70% edge over its own 12% tint. Beside it is a control that is not chosen.
    const control = requireToken(tokens, 'control')
    const edge = blendHslOverHsl(requireToken(tokens, 'primary'), control, 0.7 + 0.3 * 0.12)
    expect(contrastRatioRgb(control, edge)).toBeGreaterThanOrEqual(3)
  })

  it.each(accentThemeModes)('%s accent text pairs meet 4.5:1', (_label, tokens) => {
    for (const [foreground, background] of textPairs) {
      expect(
        contrastRatio(requireToken(tokens, foreground), requireToken(tokens, background)),
        `${foreground} on ${background}`
      ).toBeGreaterThanOrEqual(4.5)
    }

    const activeAccentBackground = blendHslOverHsl(
      requireToken(tokens, 'accent'),
      requireToken(tokens, 'background'),
      0.7
    )
    expect(contrastRatioRgb(requireToken(tokens, 'accent-foreground'), activeAccentBackground)).toBeGreaterThanOrEqual(
      4.5
    )
  })
})
