import { Duplex, type Readable } from 'node:stream';

/**
 * A log as a duplex, which is what travels over an agent's link. Nobody writes
 * to it. `failureOf` turns the source's error into the stream's own.
 */
export const logDuplex = (
  source: Readable,
  failureOf: (error: unknown) => unknown,
): Duplex => {
  let ended = false;
  const stream = new Duplex({
    // Closes the unused half as well once the log was read.
    allowHalfOpen: false,
    read: () => void source.resume(),
    write: (_chunk, _encoding, done) => done(),
    destroy: (error, done) => {
      source.destroy();
      done(error);
    },
  });
  const fail = (error: unknown) => stream.destroy(failureOf(error) as Error);
  source.on('data', (chunk: Buffer) => {
    if (!stream.push(chunk)) source.pause();
  });
  source.once('end', () => {
    ended = true;
    stream.push(null);
  });
  source.on('error', fail);
  source.once('close', () => {
    if (!ended) fail(new Error('The log was cut off.'));
  });
  return stream;
};
