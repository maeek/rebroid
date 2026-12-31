import type { AnyAuthMethod, ParsedKey, Prompt } from 'ssh2';
import {
  remoteDesktopLimits,
  type RemoteDesktopKeyProblem,
} from '@rebroid/core/contracts/remote-desktop-values';
import { ConsoleFailure } from '../console-failure';
import type { SignIn, SignInExchange } from '../sign-in-exchange';
import { readSigningKey } from './private-key';

/** How often a server may ask in one sign-in. */
const maxQuestions = 10;
/** How many private keys a person may try in one sign-in. */
const maxKeys = 5;
/** The longest text of a question that reaches the browser. */
const maxText = 1_000;

/** Asking for a password comes before sending one, because it also carries one-time codes. */
const methods = ['publickey', 'keyboard-interactive', 'password'] as const;
type Method = (typeof methods)[number];

const refused = () => new ConsoleFailure('sign_in_refused');

/**
 * One sign-in to an SSH server, as ssh2 asks for its steps. Every method is
 * tried at most once and the typed password is sent at most once, so one
 * sign-in of a person never counts as several wrong passwords.
 */
export class SshSignIn {
  private username = '';
  private key: ParsedKey | null = null;
  /** The typed password, until it is sent. */
  private password: Buffer | null = null;
  /** The same bytes, which ssh2 holds for as long as the connection lasts. */
  private sentPassword: Buffer | null = null;
  private readonly tried = new Set<Method>();
  private questions = 0;

  /** `fail` ends the connection. The person who signs in is told the `command` that it runs. */
  constructor(
    private readonly exchange: SignInExchange,
    private readonly fail: (error: unknown) => void,
    private readonly command?: string,
  ) {}

  /** The next step, from the methods the server still takes. Null before the first one. */
  async next(left: readonly string[] | null): Promise<AnyAuthMethod> {
    if (left === null) {
      await this.ask();
      // Tells which methods there are. A server without a sign-in lets in at once.
      return { type: 'none', username: this.username };
    }
    if (this.tried.size === 0) this.exchange.onMethods(left);
    const method = methods.find(
      (candidate) =>
        left.includes(candidate) &&
        !this.tried.has(candidate) &&
        this.can(candidate),
    );
    if (!method) throw refused();
    this.tried.add(method);
    this.exchange.failsAs = 'sign_in_refused';
    return this.stepOf(method);
  }

  /** Drops what was typed. */
  forget() {
    this.sentPassword?.fill(0);
    this.password?.fill(0);
    this.sentPassword = null;
    this.password = null;
    this.key = null;
  }

  private async ask() {
    const { signal } = this.exchange;
    let problem: RemoteDesktopKeyProblem | undefined;
    /** The saved sign-in, while only the passphrase of its key is missing. */
    let locked: SignIn | null = null;
    for (let keys = 0; keys < maxKeys; keys += 1) {
      // Whoever saved the sign-in chose it for this command already.
      const typed = await (locked
        ? this.exchange.askSignIn('passphrase', { problem })
        : this.exchange.askSignIn('username-password', {
            problem,
            command: this.command,
          }));
      const signIn: SignIn = locked
        ? { ...locked, passphrase: typed.passphrase }
        : typed;
      const { username, password, privateKey, certificate, passphrase } =
        signIn;
      if (!username) throw refused();
      const key = privateKey
        ? await readSigningKey(
            { privateKey, certificate, passphrase },
            { signal },
          )
        : null;
      if (typeof key !== 'string') {
        this.username = username;
        this.password = password ? Buffer.from(password) : null;
        this.key = key;
        return;
      }
      problem = key;
      if (key !== 'passphrase' || !this.exchange.isKnownSignIn) continue;
      locked = signIn;
      // Nobody typed a wrong one yet.
      problem = undefined;
    }
    throw refused();
  }

  private can(method: Method): boolean {
    if (method === 'publickey') return this.key !== null;
    return method === 'keyboard-interactive' || this.password !== null;
  }

  private stepOf(method: Method): AnyAuthMethod {
    const { username } = this;
    switch (method) {
      case 'publickey':
        return { type: method, username, key: this.key as ParsedKey };
      case 'keyboard-interactive':
        return {
          type: method,
          username,
          prompt: (name, instructions, _language, prompts, finish) => {
            this.answer(name, instructions, prompts).then(finish, this.fail);
          },
        };
      case 'password':
        return {
          type: method,
          username,
          // ssh2 takes bytes as well, which its types do not say. They can be wiped.
          password: this.takePassword() as unknown as string,
        };
    }
  }

  private takePassword(): Buffer {
    this.sentPassword = this.password;
    this.password = null;
    return this.sentPassword as Buffer;
  }

  private async answer(
    name: string,
    instructions: string,
    prompts: readonly Prompt[],
  ): Promise<string[]> {
    this.questions += 1;
    if (
      this.questions > maxQuestions ||
      prompts.length > remoteDesktopLimits.prompts
    ) {
      throw refused();
    }
    // One hidden question is the one for the password that was typed already.
    if (prompts.length === 1 && !prompts[0].echo && this.password) {
      return [this.takePassword().toString()];
    }
    return this.exchange.askAnswers({
      name: name.slice(0, maxText),
      instructions: instructions.slice(0, maxText),
      prompts: prompts.map(({ prompt, echo }) => ({
        text: prompt.slice(0, maxText),
        echo: echo === true,
      })),
    });
  }
}
