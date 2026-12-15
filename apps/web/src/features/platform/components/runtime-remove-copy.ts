/**
 * The title and confirm label of a dialog that removes Docker resources, shared by the lists and detail pages:
 * "Remove “redroid”?" for one, "Remove 3 images?" for several.
 */
export const removeResourceCopy = (noun: 'image' | 'network' | 'volume', labels: readonly string[]) =>
  labels.length === 1
    ? { title: `Remove “${labels[0]}”?`, confirmLabel: `Remove ${noun}` }
    : { title: `Remove ${labels.length} ${noun}s?`, confirmLabel: `Remove ${noun}s` }
