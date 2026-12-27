// Values that browser code checks with, kept apart from the schemas and zod.

export const machineFileLimits = {
  /** The characters of a path. */
  path: 4_096,
  /** The entries of a folder that a listing holds. */
  entries: 2_000,
  /** The bytes of a file that is sent to a machine over SSH. */
  upload: 256 * 1024 * 1024,
  /** The bytes of a file that is sent to a container. */
  workspaceUpload: 64 * 1024 * 1024,
  /** The characters of a file's name. */
  name: 255,
};
