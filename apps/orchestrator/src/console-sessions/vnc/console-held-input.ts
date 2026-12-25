import {
  encodeKeyEvent,
  encodePointerEvent,
  encodeQemuExtendedKeyEvent,
  type ClientMessage,
} from '@rebroid/rfb';

/** More keys than anyone holds; a viewer cannot make the list grow without end. */
const maxHeldKeys = 256;

/** The keys and pointer buttons a viewer holds pressed on the machine. */
export class HeldInput {
  /** The release of every held key, by the key it releases. */
  private readonly keys = new Map<string, Buffer>();
  private pointer: { x: number; y: number } | null = null;

  /** Notes a message that was passed on to the machine. */
  passed(message: ClientMessage) {
    switch (message.type) {
      case 'keyEvent':
        this.key(
          `keysym:${message.keysym}`,
          message.down,
          encodeKeyEvent(false, message.keysym),
        );
        break;
      case 'qemuExtendedKeyEvent':
        this.key(
          `keycode:${message.keycode}`,
          message.down,
          encodeQemuExtendedKeyEvent(false, message.keysym, message.keycode),
        );
        break;
      case 'pointerEvent':
        this.pointer =
          message.buttons === 0 ? null : { x: message.x, y: message.y };
        break;
    }
  }

  /** The messages that release everything held, the last pressed key first. Nothing is held afterwards. */
  release(): Buffer[] {
    const releases = [...this.keys.values()].reverse();
    if (this.pointer) {
      releases.push(encodePointerEvent(0, this.pointer.x, this.pointer.y));
    }
    this.keys.clear();
    this.pointer = null;
    return releases;
  }

  private key(id: string, down: boolean, release: Buffer) {
    if (!down) this.keys.delete(id);
    else if (this.keys.size < maxHeldKeys) this.keys.set(id, release);
  }
}
