/**
 * Keeps a text editor in step with the value its parent renders. A render lags behind fast typing, so a value that
 * comes back can be text the editor has already left. Putting it in would drop what was typed since and move the cursor.
 */
export const createEditorTextSync = (initial: string) => {
  let current = initial
  /** Texts the parent was told about and has not rendered yet, oldest first. */
  let unrendered: string[] = []
  return {
    /** The editor's text changed. True when the parent has to hear about it. */
    edited: (text: string) => {
      if (text === current) return false
      current = text
      unrendered.push(text)
      return true
    },
    /** The parent rendered a value. True when the editor has to take it over. */
    received: (value: string) => {
      const rendered = unrendered.indexOf(value)
      if (value === current || rendered === -1) unrendered = []
      else unrendered = unrendered.slice(rendered + 1)
      if (value === current || rendered !== -1) return false
      current = value
      return true
    }
  }
}
