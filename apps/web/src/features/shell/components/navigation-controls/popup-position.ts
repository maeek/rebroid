export const navigationPopupPositions = {
  sidebar: { side: 'top', align: 'start', sideOffset: 8 },
  sidebarEnd: { side: 'top', align: 'end', sideOffset: 8 },
  // Clear the 12px between a rail button and the rail edge before adding the popup gap.
  rail: { side: 'right', align: 'end', sideOffset: 20 },
  drawer: { side: 'bottom', align: 'end', sideOffset: 4 }
} as const

export type NavigationPopupPosition = (typeof navigationPopupPositions)[keyof typeof navigationPopupPositions]
