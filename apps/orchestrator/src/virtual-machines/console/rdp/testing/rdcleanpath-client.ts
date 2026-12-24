import { der, readDer } from './der';

/** The browser's side of RDCleanPath, written apart from the code it checks. */

const version = der(0xa0, Buffer.from([0x02, 0x02, 0x0d, 0x3e]));

/** One field of a request: `[index]` around a value of type `tag`. */
export const field = (index: number, tag: number, value: Uint8Array | string) =>
  der(0xa0 + index, der(tag, Buffer.from(value as Uint8Array)));

/** A request of these fields, its version first. */
export const request = (...fields: Buffer[]) => der(0x30, version, ...fields);

/** What the browser's RDP client sends first. */
export const clientRequest = (x224: Buffer) =>
  request(
    field(2, 0x0c, 'guest:3389'),
    field(3, 0x0c, 'token'),
    field(6, 0x04, x224),
  );

export interface RdCleanPathAnswer {
  version: number;
  error: number | null;
  x224: Buffer | null;
  chain: Buffer[];
  serverAddress: string | null;
}

/** Reads an answer the way the browser's RDP client does. */
export const readAnswer = (bytes: Buffer): RdCleanPathAnswer => {
  const [body, ...rest] = readDer(bytes);
  if (rest.length > 0 || body.tag !== 0x30) {
    throw new Error('The answer is not one sequence.');
  }
  const fields = new Map(
    readDer(body.content).map(({ tag, content }) => [
      tag - 0xa0,
      readDer(content)[0].content,
    ]),
  );
  const number = (content: Buffer) => content.readIntBE(0, content.length);
  const error = fields.get(1);
  return {
    version: number(fields.get(0) ?? Buffer.alloc(1)),
    error: error ? number(readDer(readDer(error)[0].content)[0].content) : null,
    x224: fields.get(6) ?? null,
    chain: readDer(fields.get(7) ?? Buffer.alloc(0)).map(
      ({ content }) => content,
    ),
    serverAddress: fields.get(9)?.toString() ?? null,
  };
};
