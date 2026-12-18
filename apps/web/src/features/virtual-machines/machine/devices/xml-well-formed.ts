/** Whether the browser parses the text as XML. The server checks the fragment again against its schema rules. */
export const xmlWellFormed = (xml: string) => {
  if (typeof DOMParser === 'undefined') return true
  try {
    const document = new DOMParser().parseFromString(xml, 'application/xml')
    return document.getElementsByTagName('parsererror').length === 0
  } catch {
    return true
  }
}
