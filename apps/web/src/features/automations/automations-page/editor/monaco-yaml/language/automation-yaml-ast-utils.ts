import { isMap, isScalar, isSeq, type ParsedNode } from 'yaml'

/** The text of a field of a map, where it is a plain value. */
export const yamlValueOf = (node: ParsedNode | null, key: string): unknown => {
  const value = isMap(node) ? node.get(key, true) : undefined
  return isScalar(value) ? value.value : undefined
}

const containsYamlOffset = (node: ParsedNode, offset: number) => {
  const range = node.range
  if (!range) return false
  const [start, , end] = range
  return offset >= start && offset <= end
}

export const yamlPathAt = (
  node: ParsedNode | null,
  offset: number,
  path: Array<string | number> = []
): Array<string | number> => {
  if (!node || !containsYamlOffset(node, offset)) return path

  if (isMap(node)) {
    for (const pair of node.items) {
      const key = isScalar(pair.key) ? String(pair.key.value) : null
      if (!key || !pair.value || !containsYamlOffset(pair.value, offset)) continue
      return yamlPathAt(pair.value, offset, [...path, key])
    }
    return path
  }

  if (isSeq(node)) {
    for (let index = 0; index < node.items.length; index += 1) {
      const item = node.items[index]
      if (!item || !containsYamlOffset(item, offset)) continue
      return yamlPathAt(item, offset, [...path, index])
    }
  }

  return path
}

/** The path of the property whose name is at the offset, or null where no name is. */
export const yamlKeyPathAt = (
  node: ParsedNode | null,
  offset: number,
  path: Array<string | number> = []
): Array<string | number> | null => {
  const isInside = (item: ParsedNode | null | undefined) => Boolean(item && containsYamlOffset(item, offset))
  if (isMap(node)) {
    for (const pair of node.items) {
      if (!isScalar(pair.key)) continue
      const here = [...path, String(pair.key.value)]
      if (isInside(pair.key)) return here
      // The end of a value can be the start of the next name, so a value without the name is not the answer.
      const found = pair.value && isInside(pair.value) ? yamlKeyPathAt(pair.value, offset, here) : null
      if (found) return found
    }
  }
  if (isSeq(node))
    for (const [index, item] of node.items.entries()) {
      const found = item && isInside(item) ? yamlKeyPathAt(item, offset, [...path, index]) : null
      if (found) return found
    }
  return null
}

export const yamlNodeAtPath = (node: ParsedNode | null, path: Array<string | number>): ParsedNode | null => {
  let current = node

  for (const pathItem of path) {
    if (typeof pathItem === 'string') {
      if (!current || !isMap(current)) return null
      const pair = current.items.find(item => isScalar(item.key) && item.key.value === pathItem)
      current = pair?.value ? pair.value : null
      continue
    }

    if (!current || !isSeq(current)) return null
    current = current.items[pathItem] ? current.items[pathItem] : null
  }

  return current
}
