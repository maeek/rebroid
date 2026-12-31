import { describe, it, expect, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { InProcessChangeBus } from './in-process-change-bus';

describe('InProcessChangeBus', () => {
  it('reaches the other listeners and the publisher returns when one throws', () => {
    const warn = vi.spyOn(Logger, 'warn').mockReturnValue();
    const bus = new InProcessChangeBus();
    const heard = vi.fn();
    bus.subscribe(() => {
      throw new Error('broken');
    });
    bus.subscribe(heard);

    expect(() => bus.publish('restore', 'everyone')).not.toThrow();
    bus.publish('features', { ownerUserId: 'alice' });

    expect(heard.mock.calls).toEqual([
      ['restore', 'everyone'],
      ['features', { ownerUserId: 'alice' }],
    ]);
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  it('forgets a listener that unsubscribed', () => {
    const bus = new InProcessChangeBus();
    const heard = vi.fn();
    const stop = bus.subscribe(heard);
    stop();

    bus.publish('restore', 'everyone');

    expect(heard).not.toHaveBeenCalled();
  });
});
