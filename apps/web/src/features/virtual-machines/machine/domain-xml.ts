/** A parsed XML element: enough of XML for libvirt's domain definitions, which carry no DTD or CDATA. */
export type XmlElement = {
  name: string
  attributes: Record<string, string>
  children: XmlElement[]
  text: string
  start: number
  end: number
}

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

const decode = (value: string) =>
  value.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (whole, entity: string) => {
    if (entity.startsWith('#')) {
      const point = /^#x/i.test(entity) ? Number.parseInt(entity.slice(2), 16) : Number(entity.slice(1))
      return point >= 0 && point <= 0x10ffff ? String.fromCodePoint(point) : whole
    }
    return entities[entity] ?? whole
  })

/** Parses an XML document into its root element, or null when it is not well formed. */
export const parseXml = (xml: string): XmlElement | null => {
  const root: XmlElement = { name: '#root', attributes: {}, children: [], text: '', start: 0, end: xml.length }
  const stack: XmlElement[] = [root]
  const token = new RegExp(
    [
      String.raw`<!--[\s\S]*?-->`,
      String.raw`<\?[\s\S]*?\?>`,
      String.raw`<!\[CDATA\[([\s\S]*?)\]\]>`,
      String.raw`<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>`,
      String.raw`([^<]+)`
    ].join('|'),
    'g'
  )
  let consumed = 0
  for (const match of xml.matchAll(token)) {
    if (match.index !== consumed) return null
    consumed = match.index + match[0].length
    const [, cdata, closing, name, attributeText, selfClosing, text] = match
    const parent = stack.at(-1)
    if (!parent) return null
    if (text !== undefined || cdata !== undefined) {
      parent.text += decode(text ?? '') + (cdata ?? '')
      continue
    }
    if (!name) continue
    if (closing) {
      if (parent.name !== name) return null
      parent.text = parent.text.trim()
      parent.end = consumed
      stack.pop()
      continue
    }
    const attributes: Record<string, string> = {}
    for (const [, key, double, single] of (attributeText ?? '').matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
      attributes[key] = decode(double ?? single ?? '')
    }
    const element: XmlElement = { name, attributes, children: [], text: '', start: match.index, end: consumed }
    parent.children.push(element)
    if (!selfClosing) stack.push(element)
  }
  if (consumed !== xml.length || stack.length !== 1) return null
  return root.children.length === 1 ? root.children[0] : null
}

export const child = (element: XmlElement | undefined, name: string) =>
  element?.children.find(candidate => candidate.name === name)
