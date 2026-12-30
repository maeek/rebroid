import type { Ref } from 'react'
import type { ConsoleChord, ConsoleKey } from './console-keys'
import type { ConsoleQuality } from './console-quality'
import type { ConsoleScalingMode } from './console-session'
import type { ConsoleTraffic } from './console-traffic'
import type { VirtualMachineKeyboardLayout } from '@/shared/contracts/virtual-machines'
import type { HeldPicture } from '@/shared/ui/screen-stage/held-picture'
import type { RemoteDesktopEffects } from '@rebroid/core/contracts/remote-desktop-values'

/** What a screen does for the player, whatever it speaks. This file imports no player library, so any module can use it. */
export type ConsoleScreenHandle = {
  focus: () => void
  /** The size of the guest's picture, or null before the first frame. */
  guestSize: () => { width: number; height: number } | null
} & Partial<KeyboardScreenHandle> &
  Partial<VncScreenHandle> &
  Partial<RdpScreenHandle> &
  Partial<TerminalScreenHandle>

/** What a screen that takes keys can do. */
type KeyboardScreenHandle = {
  /** Presses a chord: every key down in order, then up in reverse. */
  sendChord: (chord: ConsoleChord) => void
  /** Types text on a guest with this keyboard layout. Returns the characters the layout has no key for. */
  sendText: (text: string, layout: VirtualMachineKeyboardLayout) => string
  /** Presses and releases one key. */
  tapKey: (key: ConsoleKey) => void
}

/** What only a VNC screen can do. */
type VncScreenHandle = {
  pasteClipboard: (text: string) => void
  /** What came over the connection so far, or null before it opened. */
  traffic: () => ConsoleTraffic | null
}

/** What only a Remote Desktop screen can do. */
type RdpScreenHandle = {
  /** Brings up the keyboard of a phone. What is typed there comes to `touchKeyboard`. */
  openKeyboard: () => void
  sendCtrlAltDel: () => void
  sendWindowsKey: () => void
  /** Sends what the browser's clipboard holds. The browser may ask the person first. */
  sendClipboard: () => Promise<void>
  /** Puts files on the guest's clipboard. Settles once a paste there took them all, and fails when none did in time. */
  offerFiles: (files: File[]) => Promise<void>
}

/** A file that was copied in a Remote Desktop guest. It can be read until something else is copied there. */
export type CopiedFile = {
  name: string
  /** With the copied folders that it is in. */
  path: string
  bytes: number
  read: () => Promise<Blob>
}

/** What only a terminal can do. It also takes text through `pasteClipboard`. */
type TerminalScreenHandle = {
  /** The text that is marked. On a touch screen, where nothing can be marked, the text that shows. */
  selection: () => string
}

/**
 * Signs in to a computer over the session's socket, before the screen starts. It calls `ready` in the handler of the
 * message that ends the sign-in, so a screen that starts right there misses nothing of what follows. `failed` says that
 * the socket brought something that is no sign-in. Returns how to stop.
 */
export type SessionSignIn = (socket: WebSocket, screen: { ready: () => void; failed: () => void }) => () => void

/** The guest account a person typed. It stays in the page's memory and goes only to the guest. */
export type RdpCredentials = { username: string; password: string; domain?: string }

export type RemoteDesktopOptions = {
  /** Read once, when the connection asks for them. Never a value, so no component holds the password. */
  credentials: () => RdpCredentials | null
  /** The keyboard layout to ask the computer for. Without one it takes its own. */
  keyboardLayout?: VirtualMachineKeyboardLayout | null
  effects?: RemoteDesktopEffects
  /** The computer whose shared folder shows there as a drive, as `sharedFolderOf` names it. Without one, none does. */
  sharedFolder?: string
}

export type ConsoleScreenProps = {
  /** The handle for input and clipboard. A prop rather than `ref`, which `next/dynamic` does not forward. */
  handle: Ref<ConsoleScreenHandle>
  /** The session's URL. The screen opens the socket itself, so it can read the close code and reason. */
  url: string
  viewOnly: boolean
  scaling: ConsoleScalingMode
  quality: ConsoleQuality
  /** Keep the browser's and the guest's clipboard the same. Remote Desktop does so by itself. */
  syncClipboard: boolean
  /** For Remote Desktop only. */
  remoteDesktop?: RemoteDesktopOptions
  /** For VNC and SSH, where the computer may ask for a sign-in. A console signs in by itself. */
  signIn?: SessionSignIn
  /** For a terminal only. */
  terminal?: { fontSize: number; keys: boolean }
  /** What a person types on the keyboard of a phone, for a screen that brings it up itself. Only Remote Desktop does. */
  touchKeyboard: {
    onText: (text: string) => void
    onKey: (key: ConsoleKey) => void
    onOpen: (open: boolean) => void
  }
  /** Play the guest's sound, where it has any. */
  sound: boolean
  /**
   * Remote Desktop says whether the guest checked the sign-in before it opened. The orchestrator signs in for the others,
   * so there it always was.
   */
  onConnected: (signInChecked?: boolean) => void
  /** The guest shows this picture, or the person already uses the screen without one. May come more than once. */
  onPainted: (picture: HeldPicture | null) => void
  /** `focused` says whether the screen had the keyboard focus, and `picture` is the last one it showed. */
  onClosed: (event: { reason: string; focused: boolean; picture: HeldPicture | null }) => void
  /** The player takes the screen away while it still shows a picture. */
  onTaken: (picture: HeldPicture) => void
  onClipboard: (text: string) => void
  /** The machine can send sound. A console does not know that before it opened, and Remote Desktop does not say it. */
  onSoundAvailable: () => void
  /** Files were copied in the guest. Only Remote Desktop has any. */
  onCopiedFiles: (files: CopiedFile[]) => void
  /**
   * Files wait on the guest's clipboard, `pasted` when the person has pressed the keys for that already. `sent` settles
   * as `offerFiles` does.
   */
  onSentFiles: (count: number, sent: Promise<void>, pasted: boolean) => void
  /** The person asked for the keyboard back, from a screen that takes every key. */
  onLeave: () => void
}
