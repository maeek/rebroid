export const surfaceChromeHeight = 32
const surfaceChromeGap = 6
export const workspacePadding = 16
export const viewerControlRailWidth = 32
export const controlRailGap = 8
const fallbackDisplayViewportHeight = 640

export const fitAspectRatio = (ratio: number, maxWidth: number, maxHeight: number) => {
  const widthFromHeight = maxHeight * ratio
  if (widthFromHeight <= maxWidth) {
    return {
      width: Math.round(widthFromHeight),
      height: Math.round(maxHeight)
    }
  }

  return {
    width: Math.round(maxWidth),
    height: Math.round(maxWidth / ratio)
  }
}

export const getDisplayViewportSize = ({
  ratio,
  workspaceSize,
  controlsEnabled,
  compact = false,
  fill = false
}: {
  ratio: number
  workspaceSize: { width: number; height: number; railWidth?: number; chromeHeight?: number; headerSpace?: number }
  controlsEnabled: boolean
  compact?: boolean
  /** Takes all the room there is, for a display that is resized to fill it. */
  fill?: boolean
}) => {
  const place = (width: number, height: number) =>
    fill ? { width: Math.round(width), height: Math.round(height) } : fitAspectRatio(ratio, width, height)
  if (compact) {
    return place(
      Math.max(1, (workspaceSize.width || 320) - workspacePadding),
      Math.max(1, (workspaceSize.height || fallbackDisplayViewportHeight) - workspacePadding)
    )
  }

  const railSpace = controlsEnabled ? (workspaceSize.railWidth ?? viewerControlRailWidth) + controlRailGap : 0
  const availableWidth = workspaceSize.width ? Math.max(1, workspaceSize.width - workspacePadding - railSpace) : 320
  const availableHeight = workspaceSize.height
    ? Math.max(
        1,
        workspaceSize.height -
          workspacePadding -
          (workspaceSize.chromeHeight ?? surfaceChromeHeight) -
          surfaceChromeGap -
          (workspaceSize.headerSpace ?? 0)
      )
    : fallbackDisplayViewportHeight
  return place(availableWidth, availableHeight)
}
