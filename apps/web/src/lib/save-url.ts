/** Has the browser save what is at an address, which may be a data URL, under a name. */
export const saveUrl = (url: string, fileName: string) => {
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
}

/** Has the browser save what the page holds, under a name. */
export const saveBlob = (content: Blob, fileName: string) => {
  const url = URL.createObjectURL(content)
  saveUrl(url, fileName)
  // The browser reads it after the click.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
