/** What a user may put on a machine. The orchestrator enforces the same bounds. */
export const machineMetadataLimits = {
  maxTags: 20,
  maxTagLength: 32,
  maxNoteLength: 2_000,
  maxDisplayNameLength: 64
} as const
