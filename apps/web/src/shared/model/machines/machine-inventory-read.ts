/** What the server read of one kind of machine for the Machines list. A failure never fails the page. */
export type MachineInventoryRead<Abilities, List> =
  /** The account may not see them, or the feature is off: the list says nothing about them. */
  | { status: 'hidden' }
  | { status: 'unavailable'; abilities: Abilities }
  | {
      status: 'ready'
      abilities: Abilities
      list: List
      /** Owner names by user id, read for administrators only. */
      ownerNames: Record<string, string>
    }
