/** Has the browser save what is at an address, which may be a data URL, under a name. */
export const saveUrl = (url: string, fileName: string) => {
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
}
