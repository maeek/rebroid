import { Logger } from '@nestjs/common';
import { ErrorNumber } from '@rebroid/libvirt-rpc';
import { deferred, libvirtError } from '../testing/fake-libvirt';
import { XmlParseError } from '../xml/xml-document';
import {
  hasCode,
  optionalRead,
  speculative,
  together,
  xmlReader,
} from './read-calls';

describe('together', () => {
  it('answers in the order asked, passing plain values through', async () => {
    const slow = deferred<string>();
    const answers = together([slow.promise, Promise.resolve(2), null]);
    slow.resolve('one');

    await expect(answers).resolves.toEqual(['one', 2, null]);
  });

  it('reports the first failure of the list, not the first to arrive', async () => {
    const lookup = deferred();
    const answers = together([
      lookup.promise,
      Promise.reject(new Error('other')),
    ]);
    lookup.reject(new Error('lookup'));

    await expect(answers).rejects.toThrow('lookup');
  });
});

describe('speculative', () => {
  it('still fails for a caller that needs the answer', async () => {
    const read = speculative(Promise.reject(new Error('failed')));

    await expect(read).rejects.toThrow('failed');
  });
});

describe('optionalRead', () => {
  const optional = optionalRead(hasCode(new Set([ErrorNumber.ERR_NO_SUPPORT])));

  it('is null only for the errors that mean the host cannot answer', async () => {
    await expect(optional(async () => 1)).resolves.toBe(1);
    await expect(
      optional(() => Promise.reject(libvirtError(ErrorNumber.ERR_NO_SUPPORT))),
    ).resolves.toBeNull();
    const gone = libvirtError(ErrorNumber.ERR_NO_DOMAIN);
    await expect(optional(() => Promise.reject(gone))).rejects.toBe(gone);
  });
});

describe('xmlReader', () => {
  it('fails safely for XML it cannot read and logs none of it', () => {
    const logger = new Logger('test');
    const warn = jest.spyOn(logger, 'warn').mockImplementation();
    const parsed = xmlReader(logger, 'Unreadable.');

    expect(() =>
      parsed(() => {
        throw new XmlParseError('/secret/path');
      }),
    ).toThrow(expect.objectContaining({ kind: 'Failed' }));
    expect(warn).toHaveBeenCalledWith('Unreadable.');
    expect(() =>
      parsed(() => {
        throw new TypeError('bug');
      }),
    ).toThrow(TypeError);
  });
});
