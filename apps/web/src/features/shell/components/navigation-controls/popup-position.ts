export const navigationPopupPositions = {
  sidebar: { side: 'top', align: 'start', sideOffset: 8 },
  // Beside the sidebar or the rail, never over it: clears the 12px between the button and the edge, then leaves a gap.
  beside: { side: 'right', align: 'end', sideOffset: 20 },
  drawer: { side: 'bottom', align: 'end', sideOffset: 4 }
} as const

export type NavigationPopupPosition = (typeof navigationPopupPositions)[keyof typeof navigationPopupPositions]
