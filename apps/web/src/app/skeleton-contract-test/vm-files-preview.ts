import { actionOk } from '@/shared/actions/action-result'
import type { MachineFiles } from '@rebroid/core/contracts/machine-files'
import type { MachineRdpInfo } from '@rebroid/core/virtual-machines/console'

/** What the preview guest offers over Remote Desktop, so that its files have both of their sources. */
export const previewRdpInfo: MachineRdpInfo = {
  state: 'available',
  addresses: ['192.168.122.40'],
  storedAddress: null,
  certificate: { state: 'none', pinned: null, offered: null },
  signInId: null
}

const socketUrl = 'wss://preview.invalid/console/vm/sessions/preview-files'

const folders: Record<string, MachineFiles['entries']> = {
  '': [
    { name: 'projects', kind: 'folder', bytes: null, modifiedAt: '2026-12-20T10:00:00.000Z' },
    { name: 'build-log-2026-12-21.txt', kind: 'file', bytes: 48_213, modifiedAt: '2026-12-21T08:14:00.000Z' },
    { name: 'release.tar.gz', kind: 'file', bytes: 73_400_320, modifiedAt: '2026-12-19T16:40:00.000Z' }
  ],
  projects: [{ name: 'readme.md', kind: 'file', bytes: 912, modifiedAt: '2026-12-18T09:00:00.000Z' }]
}

/** An SSH server that takes any sign-in at once, and has no terminal. */
class PreviewFilesSocket extends EventTarget {
  readyState = 1
  constructor(readonly url: string) {
    super()
    window.setTimeout(() => {
      this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ type: 'ready', encrypted: true }) }))
    }, 300)
  }
  send() {
    // The preview server reads nothing.
  }
  close(code = 1000, reason = '') {
    if (this.readyState === 3) return
    this.readyState = 3
    this.dispatchEvent(new CloseEvent('close', { code, reason }))
  }
}

/** Answers the files of a linked SSH connection from here, session and listings alike. */
export const installFilesPreview = () => {
  const page = window as { __previewFiles?: boolean }
  if (page.__previewFiles) return
  page.__previewFiles = true
  const fetched = window.fetch.bind(window)
  window.fetch = (input, init) => {
    const { pathname, searchParams } = new URL(input instanceof Request ? input.url : String(input), location.href)
    if (pathname.endsWith('/console/rdp')) return Promise.resolve(Response.json(actionOk(previewRdpInfo)))
    if (/\/connections\/[^/]+\/sessions$/.test(pathname))
      return Promise.resolve(Response.json(actionOk({ url: socketUrl, signIn: null })))
    if (pathname.endsWith('/sessions/preview-files/files')) {
      const entries = folders[searchParams.get('path') ?? ''] ?? []
      return Promise.resolve(Response.json(actionOk({ entries, truncated: false, root: '' })))
    }
    return fetched(input, init)
  }
  window.WebSocket = new Proxy(window.WebSocket, {
    construct: (target, args: [string | URL, (string | string[])?]) =>
      String(args[0]) === socketUrl ? new PreviewFilesSocket(socketUrl) : Reflect.construct(target, args)
  })
}
