type DocsPage = 'compatibility' | 'configuration' | 'deployment' | 'egress-gateways' | 'operations' | 'user-guide'

/** A guide in `docs/`, or a section of one by the anchor that GitHub gives its heading. */
export type DocsReference = DocsPage | `${DocsPage}#${string}`

/** The guides are read on GitHub, so that a console without them in its image can link to them. */
export const docsHref = (reference: DocsReference) => {
  const [page, section] = reference.split('#')
  return `https://github.com/maeek/rebroid/blob/main/docs/${page}.md${section ? `#${section}` : ''}`
}
