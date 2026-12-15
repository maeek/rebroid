/**
 * Copies text to the clipboard. Pass a promise to register the write during the user's gesture while the text is
 * still loading; browsers without deferred `ClipboardItem` support wait for it and write the text afterwards.
 */
export async function copyText(text: string | Promise<string>) {
  if (typeof text === 'string') return navigator.clipboard.writeText(text)
  if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
    await navigator.clipboard.writeText(await text)
    return
  }
  const content = text.then(value => new Blob([value], { type: 'text/plain' }))
  // The browser can reject clipboard permission before consuming the deferred ClipboardItem.
  void content.catch(() => undefined)
  await Promise.all([content, navigator.clipboard.write([new ClipboardItem({ 'text/plain': content })])])
}
