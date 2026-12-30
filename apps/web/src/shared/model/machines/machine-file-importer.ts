/** One kind of machine that the Machines page can make from a file. */
export type MachineFileImporter = {
  id: string
  /** Whether the account may add the kind here. */
  allowed: boolean
  /** The endings and types that the file dialog offers. */
  accept: string
  /** Whether a file is of this kind, by the text it starts with. */
  matches: (start: string) => boolean
  /** Opens the create page with the file, or says in a toast why it cannot. */
  open: (file: File) => Promise<void>
}

/** A domain XML starts with a tag or an XML declaration. Nothing else that can be imported does. */
export const startsLikeXml = (start: string) => start.trimStart().startsWith('<')
