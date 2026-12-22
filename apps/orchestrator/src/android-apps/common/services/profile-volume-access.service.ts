import { ConflictException, Injectable } from '@nestjs/common';

@Injectable()
export class ProfileVolumeAccess {
  private readonly removals = new Set<string>();

  async withRemoval<T>(
    volumeName: string,
    remove: () => Promise<T>,
  ): Promise<T> {
    if (this.removals.has(volumeName)) {
      throw new ConflictException(
        'This profile volume is in use. Retry after the current operation finishes.',
      );
    }
    this.removals.add(volumeName);
    try {
      return await remove();
    } finally {
      this.removals.delete(volumeName);
    }
  }
}
