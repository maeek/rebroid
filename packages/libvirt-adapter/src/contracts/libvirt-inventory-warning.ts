/**
 * Something about an object that the caller should know: its XML could not be
 * read, so the fields that come from the XML are empty. The object is still
 * listed with its identity and state.
 */
export interface InventoryWarning {
  code: 'xml-unreadable';
  /** A fixed, safe message. */
  message: string;
}
