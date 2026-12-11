import { ConflictException, Injectable } from '@nestjs/common';

/** Admits one connection operation per external device in this process. */
@Injectable()
export class ExternalDeviceOperationLock {
  private readonly held = new Set<string>();

  isHeld(id: string) {
    return this.held.has(id);
  }

  async run<T>(id: string, operation: () => Promise<T>) {
    if (this.held.has(id))
      throw new ConflictException(
        'A device connection operation is already in progress.',
      );
    this.held.add(id);
    try {
      return await operation();
    } finally {
      this.held.delete(id);
    }
  }
}
