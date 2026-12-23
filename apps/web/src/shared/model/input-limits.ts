export { cronExpressionLength, displayNameLength } from '@rebroid/core/text/input-limits'

/** A SHA-256 digest in hexadecimal, either case. */
export const sha256HexPattern = /^[a-fA-F0-9]{64}$/

/** A managed device runtime: the full lowercase hexadecimal Docker container ID. */
export const runtimeIdPattern = /^[a-f0-9]{64}$/

/** A workflow or run identifier as it appears in a URL. */
export const runSelectorPattern = /^[a-zA-Z0-9_-]{1,128}$/
