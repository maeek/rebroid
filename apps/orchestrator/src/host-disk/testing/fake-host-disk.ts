import { expect } from 'vitest';
import { HttpException } from '@nestjs/common';
import type { HostDiskPort } from '../contracts/host-disk.port';

/** A server disk with room, until a test sets `full`. */
export class FakeHostDisk implements HostDiskPort {
  full = false;
  readonly asked: Array<{ writesTo?: string } | undefined> = [];

  async assertRoom(options?: { writesTo?: string }) {
    this.asked.push(options);
    if (this.full)
      throw new HttpException(
        { code: 'host_disk_low', message: 'The server disk is low.' },
        507,
      );
  }
}

export const diskLowRefusal = expect.objectContaining({
  response: expect.objectContaining({ code: 'host_disk_low' }),
});
