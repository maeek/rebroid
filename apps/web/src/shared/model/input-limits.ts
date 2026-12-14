/** Length of a device, workflow, schedule, maintenance task or image recipe name. */
export const displayNameLength = { min: 2, max: 120 } as const

/** Length of a schedule or maintenance task cron expression. */
export const cronExpressionLength = { min: 5, max: 120 } as const

/** A SHA-256 digest in hexadecimal, either case. */
export const sha256HexPattern = /^[a-fA-F0-9]{64}$/

/** A managed device runtime: the full lowercase hexadecimal Docker container ID. */
export const runtimeIdPattern = /^[a-f0-9]{64}$/

/** A workflow or run identifier as it appears in a URL. */
export const runSelectorPattern = /^[a-zA-Z0-9_-]{1,128}$/
