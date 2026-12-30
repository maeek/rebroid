/** Real definitions are well under 2 KB, so anything near this is not one. */
export const deviceDefinitionMaxBytes = 64 * 1024

export const deviceDefinitionTooLarge = { key: 'tooLarge', values: { kb: deviceDefinitionMaxBytes / 1024 } } as const

/** The files that the file dialog offers. */
export const deviceDefinitionAccept = '.yaml,.yml,application/yaml,text/yaml'
