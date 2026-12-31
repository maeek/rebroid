import type { WebSocket } from '@fastify/websocket';
import type { z } from 'zod';
import type {
  RemoteDesktopClientMessage,
  RemoteDesktopServerMessage,
} from '@rebroid/core/contracts/remote-desktop-values';
import { remoteDesktopClientMessageSchema } from '@rebroid/core/contracts/remote-desktops';
import { abortable } from '../common/abortable';
import {
  reasonOfSignal,
  type ConsoleCloseReason,
} from './console-close-reasons';
import { ConsoleFailure } from './console-failure';

export const signInLimits = {
  /** The longest message. A private key fits with everything else a sign-in has. */
  frameBytes: 32 * 1024,
  /** For the server's part, from the start and again after every answer of a person. */
  connectingMs: 15_000,
  /** For a person to answer. */
  personMs: 120_000,
} as const;

type ClientMessage = z.output<typeof remoteDesktopClientMessageSchema>;
type MessageOf<T extends ClientMessage['type']> = Extract<
  ClientMessage,
  { type: T }
>;
export type SignIn = Omit<
  Extract<RemoteDesktopClientMessage, { type: 'sign-in' }>,
  'type'
>;
type Prompts = Omit<
  Extract<RemoteDesktopServerMessage, { type: 'prompts' }>,
  'type'
>;
type SignInNeeded = Extract<
  RemoteDesktopServerMessage,
  { type: 'sign-in-needed' }
>;
type SignInFields = SignInNeeded['fields'];

/** A sign-in that is known already, or null when the person has to be asked after all. */
export type KnownSignIn = () => Promise<SignIn | null>;

/** Whether it has what the server asks for. */
const answers = (
  { username, password, privateKey, passphrase }: SignIn,
  fields: SignInFields,
) => {
  switch (fields) {
    case 'passphrase':
      return Boolean(passphrase);
    case 'password':
      return Boolean(password);
    case 'username-password':
      return Boolean(username) && Boolean(password || privateKey);
  }
};

interface Waiting {
  type: 'sign-in' | 'answers';
  resolve: (message: ClientMessage) => void;
}

const textOf = (data: Buffer | ArrayBuffer | Buffer[]): Buffer => {
  if (Buffer.isBuffer(data)) return data;
  return Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data);
};

/**
 * The JSON messages in front of a session whose sign-in Rebroid does itself.
 * It reads the socket from its construction, which belongs right after the
 * upgrade: a browser may send its sign-in before it is asked. After `ready`
 * the socket is the caller's, who must listen to it in the same turn.
 *
 * What a browser sends here is secret. It is never logged, sent back or put
 * into an error, and nothing here keeps it once it was handed over.
 */
export class SignInExchange {
  /** Aborts with the session's own reason, or with a `ConsoleFailure` when the browser breaks the protocol or the time is up. */
  readonly signal: AbortSignal;
  /** The size of the browser's terminal, once it said. */
  terminalSize: { cols: number; rows: number } | null = null;
  /**
   * What a failure without a reason of its own means now. While a server
   * decides on credentials it is `sign_in_refused`: many just hang up, and
   * anything else would make the browser send them again by itself.
   */
  failsAs: ConsoleCloseReason = 'upstream_failed';
  /** The last sign-in was the known one and nobody typed it. */
  isKnownSignIn = false;
  /** Called with the ways to sign in that an SSH server offers. */
  onMethods: (methods: readonly string[]) => void = () => undefined;
  private readonly problem = new AbortController();
  private timer: NodeJS.Timeout | undefined;
  private waiting: Waiting | null = null;
  /** A sign-in that came before it was asked for. */
  private early: SignIn | null = null;
  private hasSignIn = false;
  private known: KnownSignIn | null = null;

  constructor(
    private readonly socket: WebSocket,
    private readonly session: AbortSignal,
  ) {
    this.signal = AbortSignal.any([session, this.problem.signal]);
    socket.on('message', this.onMessage);
    this.limitConnecting();
  }

  /** Uses this for the first question, unless the browser sent a sign-in by then. */
  offer(known: KnownSignIn) {
    this.known = known;
  }

  /** Asks for the sign-in, unless the browser sent it already or it is known. `problem` says why it is asked for again, and `command` what it will run. */
  async askSignIn(
    fields: SignInFields,
    { problem, command }: Pick<SignInNeeded, 'problem' | 'command'> = {},
  ): Promise<SignIn> {
    this.signal.throwIfAborted();
    const { early, known } = this;
    this.early = null;
    this.known = null;
    this.isKnownSignIn = false;
    if (early) return early;
    const signIn = known && (await abortable(known(), this.signal));
    if (signIn && answers(signIn, fields)) {
      this.isKnownSignIn = true;
      return signIn;
    }
    return this.ask(
      { type: 'sign-in-needed', fields, problem, command },
      'sign-in',
    );
  }

  /** Asks the server's own questions. The answers are in their order. */
  async askAnswers(prompts: Prompts): Promise<string[]> {
    this.signal.throwIfAborted();
    const { answers } = await this.ask(
      { type: 'prompts', ...prompts },
      'answers',
    );
    if (answers.length !== prompts.prompts.length) {
      this.fail('protocol_error');
      this.signal.throwIfAborted();
    }
    return answers;
  }

  /** Tells the browser that the session is open, and lets go of the socket. */
  ready(isEncrypted: boolean) {
    this.signal.throwIfAborted();
    this.failsAs = 'upstream_failed';
    this.dispose();
    this.send({ type: 'ready', encrypted: isEncrypted });
  }

  /** The close reason for what a step in this exchange, or after it, failed with. */
  reasonOf(error: unknown): ConsoleCloseReason {
    if (this.session.aborted) return reasonOfSignal(this.session);
    // Whatever failed because of an abort, the abort says why.
    const cause: unknown = this.signal.aborted ? this.signal.reason : error;
    return cause instanceof ConsoleFailure ? cause.closeReason : this.failsAs;
  }

  /** Lets go of the socket and of everything it said. */
  dispose() {
    clearTimeout(this.timer);
    this.socket.off('message', this.onMessage);
    this.early = null;
    this.known = null;
    this.waiting = null;
  }

  private async ask<T extends Waiting['type']>(
    question: RemoteDesktopServerMessage,
    type: T,
  ): Promise<MessageOf<T>> {
    const answer = new Promise<MessageOf<T>>((resolve) => {
      this.waiting = {
        type,
        resolve: (message) => resolve(message as MessageOf<T>),
      };
    });
    this.limit(signInLimits.personMs, () => 'idle');
    this.send(question);
    const message = await abortable(answer, this.signal);
    this.limitConnecting();
    return message;
  }

  private limitConnecting() {
    this.limit(signInLimits.connectingMs, () => this.failsAs);
  }

  private limit(ms: number, reason: () => ConsoleCloseReason) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.fail(reason()), ms);
    this.timer.unref();
  }

  private send(message: RemoteDesktopServerMessage) {
    if (this.socket.readyState !== 1) return;
    this.socket.send(JSON.stringify(message), () => undefined);
  }

  private fail(reason: ConsoleCloseReason) {
    this.problem.abort(new ConsoleFailure(reason));
  }

  private readonly onMessage = (
    data: Buffer | ArrayBuffer | Buffer[],
    isBinary: boolean,
  ) => {
    if (this.signal.aborted) return;
    const message = isBinary ? null : this.read(textOf(data));
    if (!message || !this.take(message)) this.fail('protocol_error');
  };

  private read(text: Buffer): ClientMessage | null {
    if (text.length > signInLimits.frameBytes) return null;
    try {
      const parsed = remoteDesktopClientMessageSchema.safeParse(
        JSON.parse(text.toString('utf8')),
      );
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }

  /** Whether the message has a place at this point. */
  private take(message: ClientMessage): boolean {
    if (message.type === 'resize') {
      this.terminalSize = { cols: message.cols, rows: message.rows };
      return true;
    }
    const { waiting } = this;
    if (waiting?.type === message.type) {
      this.waiting = null;
      waiting.resolve(message);
    } else if (message.type === 'sign-in' && !this.hasSignIn) {
      this.early = message;
    } else {
      return false;
    }
    this.hasSignIn ||= message.type === 'sign-in';
    return true;
  }
}
