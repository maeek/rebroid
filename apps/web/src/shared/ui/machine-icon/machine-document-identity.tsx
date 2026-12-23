'use client'

import { useEffect, useRef, useState } from 'react'
import { markSubjectOf } from '@/shared/ui/branding/mark-subject'
import { useDocumentFaviconHref, useDocumentTitle, useMarkIdentity } from '@/shared/ui/document-identity'
import { MachineIconGlyph } from './machine-icon'

const svgNamespace = 'http://www.w3.org/2000/svg'

/**
 * Draws a machine's glyph on an accent tile as an SVG address, from the glyph the page rendered, so the tab icon
 * matches the tile in lists and follows the chosen accent colour.
 */
const faviconFrom = (glyph: SVGSVGElement, tile: string, ink: string) => {
  const icon = glyph.cloneNode(true) as SVGSVGElement
  icon.removeAttribute('class')
  icon.setAttribute('x', '5')
  icon.setAttribute('y', '5')
  icon.setAttribute('width', '22')
  icon.setAttribute('height', '22')
  icon.setAttribute('stroke', ink)
  icon.setAttribute('stroke-width', '2.25')
  const svg = document.createElementNS(svgNamespace, 'svg')
  svg.setAttribute('xmlns', svgNamespace)
  svg.setAttribute('viewBox', '0 0 32 32')
  const background = document.createElementNS(svgNamespace, 'rect')
  background.setAttribute('width', '32')
  background.setAttribute('height', '32')
  background.setAttribute('rx', '8')
  background.setAttribute('fill', tile)
  svg.append(background, icon)
  return `data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`
}

/** Names the tab after a machine, and shows its icon there and its kind in the Rebroid mark, while mounted. */
export const MachineDocumentIdentity = ({ title, icon }: { title: string; icon: string | null | undefined }) => {
  const glyphRef = useRef<HTMLSpanElement>(null)
  const [href, setHref] = useState<string | null>(null)
  useDocumentTitle(title)
  useDocumentFaviconHref(href)
  useMarkIdentity(markSubjectOf(icon))

  useEffect(() => {
    const draw = () => {
      const glyph = glyphRef.current?.querySelector('svg')
      if (!glyph) return
      const colors = getComputedStyle(glyphRef.current as HTMLElement)
      setHref(faviconFrom(glyph, colors.backgroundColor, colors.color))
    }
    draw()
    // The accent can change while the page is open.
    const observer = new MutationObserver(draw)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-accent', 'class'] })
    return () => observer.disconnect()
  }, [icon])

  return (
    <span
      ref={glyphRef}
      aria-hidden
      hidden
      className='bg-accent text-accent-foreground'
    >
      <MachineIconGlyph icon={icon} />
    </span>
  )
}
