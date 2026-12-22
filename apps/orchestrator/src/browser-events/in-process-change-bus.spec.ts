import { Logger } from '@nestjs/common';
import { InProcessChangeBus } from './in-process-change-bus';

describe('InProcessChangeBus', () => {
  it('reaches the other listeners and the publisher returns when one throws', () => {
    const warn = jest.spyOn(Logger, 'warn').mockImplementation();
    const bus = new InProcessChangeBus();
    const heard = jest.fn();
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
    const heard = jest.fn();
    const stop = bus.subscribe(heard);
    stop();

    bus.publish('restore', 'everyone');

    expect(heard).not.toHaveBeenCalled();
  });
});
