import { workspaceImageIds, type WorkspaceImageId } from '@rebroid/core/contracts/container-workspace-values'

/** Whether this console has a sentence and a glyph for an image. A newer orchestrator may offer others. */
export const isKnownImage = (id: string): id is WorkspaceImageId =>
  (workspaceImageIds as readonly string[]).includes(id)
