import { describe, it, expect } from 'vitest';
import {
  decodeRequest,
  encodeError,
  encodeResponse,
  maxRequestBytes,
  RdCleanPathSyntaxError,
  rdCleanPathErrors,
  requestLength,
} from './rdcleanpath';
import { der } from './testing/der';
import { connectionRequest } from './testing/fake-rdp-guest';
import {
  clientRequest,
  field,
  readAnswer,
  request,
} from './testing/rdcleanpath-client';

const hex = (text: string) => Buffer.from(text.replaceAll(' ', ''), 'hex');
const x224 = field(6, 0x04, connectionRequest);

describe('RDCleanPath', () => {
  describe('decodeRequest', () => {
    it('reads the connection request out of the bytes a client sends', () => {
      const bytes = hex('30 0d  a0 04 02 02 0d 3e  a6 05 04 03 01 02 03');

      expect(decodeRequest(bytes)).toEqual({ x224: hex('01 02 03') });
    });

    it('ignores where the browser wants to go and what it authenticates with', () => {
      expect(decodeRequest(clientRequest(connectionRequest))).toEqual({
        x224: connectionRequest,
      });
      expect(
        decodeRequest(
          request(
            field(2, 0x0c, 'elsewhere:22'),
            field(3, 0x0c, 'żółw'),
            field(4, 0x0c, 'server'),
            field(5, 0x0c, 'blob'),
            x224,
          ),
        ),
      ).toEqual({ x224: connectionRequest });
    });

    it.each([200, 300, 60_000])(
      'reads a connection request of %d bytes',
      (length) => {
        const long = Buffer.alloc(length, 7);

        expect(decodeRequest(request(field(6, 0x04, long))).x224).toEqual(long);
      },
    );

    const version = hex('a0 04 02 02 0d 3e');
    it.each<[string, Buffer]>([
      ['nothing', Buffer.alloc(0)],
      ['one byte', hex('30')],
      ['a truncated length', hex('30 82 01')],
      ['truncated content', clientRequest(connectionRequest).subarray(0, -1)],
      ['trailing bytes', Buffer.concat([request(x224), hex('00')])],
      ['an indefinite length', hex('30 80 a0 04 02 02 0d 3e 00 00')],
      [
        'an indefinite length inside',
        der(0x30, version, hex('a6 80 04 01 00 00 00')),
      ],
      ['a length of three bytes', hex('30 83 00 00 01 00')],
      ['a length that needs one byte less', hex('30 81 05 a0 03 02 01 00')],
      ['a length that needs two bytes less', hex('30 82 00 05 a0 03 02 01 00')],
      ['another type outside', der(0x31, version, x224)],
      ['no version', der(0x30, x224)],
      ['another version', der(0x30, field(0, 0x02, hex('0d3f')), x224)],
      ['a longer version', der(0x30, field(0, 0x02, hex('000d3e')), x224)],
      [
        'a version that is not a number',
        der(0x30, field(0, 0x04, hex('0d3e'))),
      ],
      ['no connection request', request()],
      ['a connection request as text', request(field(6, 0x0c, 'x'))],
      ['a destination that is not text', request(field(2, 0x04, 'x'), x224)],
      [
        'a destination that is not UTF-8',
        request(field(2, 0x0c, hex('ff')), x224),
      ],
      ['fields out of order', request(x224, field(2, 0x0c, 'guest'))],
      ['a field twice', request(x224, x224)],
      ['a field of an answer', request(x224, field(9, 0x0c, 'guest'))],
      ['an unknown field', request(x224, field(12, 0x0c, 'x'))],
      ['a field without a value', request(hex('a2 00'), x224)],
      [
        'a field with two values',
        request(der(0xa2, hex('0c 01 61'), hex('0c 01 61')), x224),
      ],
      ['a field longer than the request', der(0x30, version, hex('a6 20 04'))],
      ['text', Buffer.from('GET / HTTP/1.1')],
    ])('refuses %s', (_label, bytes) => {
      expect(() => decodeRequest(bytes)).toThrow(RdCleanPathSyntaxError);
    });
  });

  describe('requestLength', () => {
    const bytes = clientRequest(Buffer.alloc(400));

    it('waits for the header, then knows the length without the rest', () => {
      expect(
        [0, 1, 3].map((length) => requestLength(bytes.subarray(0, length))),
      ).toEqual([null, null, null]);
      expect(requestLength(bytes.subarray(0, 4))).toBe(bytes.length);
    });

    it('takes a request of 64 KiB and refuses a longer one by its header', () => {
      const header = (length: number) => {
        const start = hex('30 82 00 00');
        start.writeUInt16BE(length - 4, 2);
        return start;
      };

      expect(requestLength(header(maxRequestBytes))).toBe(maxRequestBytes);
      expect(() => requestLength(header(maxRequestBytes + 1))).toThrow(
        RdCleanPathSyntaxError,
      );
    });

    it('refuses what cannot become a request at its first byte', () => {
      expect(() => requestLength(Buffer.from('R'))).toThrow(
        RdCleanPathSyntaxError,
      );
    });
  });

  describe('the answers', () => {
    it('writes the guest’s answer and certificates as the client reads them', () => {
      const answer = {
        serverAddress: 'guest:3389',
        x224: hex('03 00 00 07 01 02 03'),
        chain: [Buffer.alloc(130, 1), Buffer.alloc(1_500, 2)],
      };

      expect(readAnswer(encodeResponse(answer))).toEqual({
        version: 3390,
        error: null,
        ...answer,
      });
      expect(
        encodeResponse({
          serverAddress: 'g',
          x224: hex('01'),
          chain: [hex('02')],
        }),
      ).toEqual(
        hex(
          '30 17  a0 04 02 02 0d 3e  a6 03 04 01 01  a7 05 30 03 04 01 02  a9 03 0c 01 67',
        ),
      );
    });

    it.each([
      [rdCleanPathErrors.general, '02 01 01'],
      [rdCleanPathErrors.unreachable, '02 01 67'],
      [rdCleanPathErrors.tls, '02 01 69'],
      [rdCleanPathErrors.certificateChanged, '02 02 40 01'],
      [rdCleanPathErrors.workflow, '02 02 40 02'],
    ])('writes error %d as the shortest number', (code, number) => {
      const bytes = encodeError(code);

      expect(bytes.toString('hex')).toContain(number.replaceAll(' ', ''));
      expect(readAnswer(bytes)).toEqual({
        version: 3390,
        error: code,
        x224: null,
        chain: [],
        serverAddress: null,
      });
    });

    it('hands on the guest’s own answer with a failed negotiation', () => {
      const refusal = hex('03 00 00 07 01 02 03');

      expect(
        readAnswer(encodeError(rdCleanPathErrors.negotiation, refusal)),
      ).toMatchObject({ error: 2, x224: refusal });
    });
  });
});
