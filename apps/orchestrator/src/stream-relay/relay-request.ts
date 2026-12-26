import {
  request as httpRequest,
  type IncomingMessage,
  type OutgoingHttpHeaders,
} from 'node:http';
import { finished, type Duplex, Readable } from 'node:stream';
import { readBoundedStreamText } from '../common/bounded-json-response';
import { StreamRelayError } from './contracts/stream-relay.port';
import { waitForRelay } from './wait-for-relay';

/** The relay answers with one short field. */
const MAX_ANSWER_BYTES = 64 * 1024;

interface RelayRequest {
  socketPath: string;
  method: string;
  path: string;
  headers: OutgoingHttpHeaders;
  body?: string | Readable;
  /** Counted from when the whole request was sent. */
  answerWithinMs: number;
  signal?: AbortSignal;
  /** Resolves a 200 before its body is read, and gives the body instead of the text. */
  keepsBody?: boolean;
}

export interface RelayAnswer {
  status: number;
  text: string;
  /** The connection after an upgrade. */
  socket?: Duplex;
  /** Still to read, and the caller's to close. */
  body?: IncomingMessage;
}

export const relayAnswerOf = async (
  response: IncomingMessage,
): Promise<RelayAnswer> => ({
  status: response.statusCode ?? 0,
  text: await readBoundedStreamText(response, MAX_ANSWER_BYTES),
});

/** Sends one request over a connection of its own. */
export const askRelay = ({
  socketPath,
  method,
  path,
  headers,
  body,
  answerWithinMs,
  signal,
  keepsBody = false,
}: RelayRequest): Promise<RelayAnswer> =>
  waitForRelay(signal, ({ resolve, fail, answerWithin }) => {
    const request = httpRequest({
      agent: false,
      socketPath,
      method,
      path,
      // The relay would close at once after it refused an upload it has not
      // read, and the answer could be lost with the connection.
      headers: { connection: 'keep-alive', ...headers },
    });
    const close = () => {
      if (body instanceof Readable) body.unpipe(request);
      request.destroy();
    };
    const unavailable = (cause: unknown) =>
      fail(new StreamRelayError('unavailable', { cause }));
    request.on('error', unavailable);
    request.once('finish', () => answerWithin(answerWithinMs));
    request.once('response', (response) => {
      if (keepsBody && response.statusCode === 200) {
        // A relay that breaks off before anyone reads must not end the process.
        response.on('error', () => undefined);
        resolve({ status: 200, text: '', body: response });
        return;
      }
      relayAnswerOf(response)
        .then((answer) => {
          resolve(answer);
          close();
        })
        .catch(unavailable);
    });
    request.once('upgrade', (response, socket: Duplex, early: Buffer) => {
      // The other end can close before the caller listens; `close` follows every error.
      socket.on('error', () => undefined);
      if (early.length > 0) socket.unshift(early);
      resolve({ status: response.statusCode ?? 0, text: '', socket });
    });
    if (body instanceof Readable) {
      finished(body, { writable: false }, (error) => {
        if (error) fail(error);
      });
      body.pipe(request);
    } else {
      request.end(body);
    }
    return close;
  });
