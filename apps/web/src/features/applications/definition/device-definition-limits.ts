/** Real definitions are well under 2 KB, so anything near this is not one. */
export const deviceDefinitionMaxBytes = 64 * 1024

export const deviceDefinitionTooLargeMessage =
  `The file is larger than ${deviceDefinitionMaxBytes / 1024} KB. ` + 'A device definition is much smaller.'
