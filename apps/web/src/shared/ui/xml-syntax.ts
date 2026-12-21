export type XmlSyntaxIssue = { kind: 'syntax' | 'declaration'; line: number; column: number }

/** Local well-formedness checking. The browser does not validate libvirt's domain schema. */
export const xmlSyntaxIssue = (xml: string): XmlSyntaxIssue | null => {
  const declarations = xml.matchAll(
    /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|(<!DOCTYPE\b|<!ENTITY\b)/gi
  )
  const declaration = Array.from(declarations).find(match => match[1])
  if (declaration) {
    const preceding = xml.slice(0, declaration.index).split(/\r\n|\r|\n/)
    return { kind: 'declaration', line: preceding.length, column: (preceding.at(-1)?.length ?? 0) + 1 }
  }
  if (typeof DOMParser === 'undefined') return null
  try {
    const document = new DOMParser().parseFromString(xml, 'application/xml')
    const error = document.getElementsByTagNameNS('*', 'parsererror')[0]
    if (!error) return null
    const description = error.textContent ?? ''
    // Chromium/WebKit, Firefox and DOMParser's compact line:column format respectively.
    const position =
      /line\s+(\d+)\s+at\s+column\s+(\d+)/i.exec(description) ??
      /line\s+number\s+(\d+)\s*,\s*column\s+(\d+)/i.exec(description) ??
      /^\s*(\d+):(\d+):/.exec(description)
    return { kind: 'syntax', line: Number(position?.[1] ?? 1), column: Number(position?.[2] ?? 1) }
  } catch {
    return { kind: 'syntax', line: 1, column: 1 }
  }
}
