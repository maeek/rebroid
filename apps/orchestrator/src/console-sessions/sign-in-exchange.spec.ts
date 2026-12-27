import { ConsoleFailure } from './console-failure';
import { SignInExchange, signInLimits } from './sign-in-exchange';
import { FakeBrowserSocket } from './testing/fake-browser-socket';

describe('SignInExchange', () => {
  const start = () => {
    const socket = new FakeBrowserSocket();
    const session = new AbortController();
    const exchange = new SignInExchange(socket.webSocket, session.signal);
    const say = (message: unknown) =>
      socket.receive(JSON.stringify(message), false);
    const told = () => socket.texts.map((text) => JSON.parse(text) as unknown);
    /** Why the exchange ended by itself. */
    const ended = () =>
      exchange.signal.aborted ? exchange.reasonOf(new Error('any')) : null;
    return { socket, session, exchange, say, told, ended };
  };
  const question = {
    name: '',
    instructions: '',
    prompts: [{ text: 'Code: ', echo: true }],
  };

  // The browser's socket reports what it sent in a microtask, which would count as a timer.
  beforeEach(() => jest.useFakeTimers({ doNotFake: ['queueMicrotask'] }));
  afterEach(() => jest.useRealTimers());

  it('uses a known sign-in once, when it has what the server asks for', async () => {
    const { exchange, say, told } = start();
    const known = jest.fn(() =>
      Promise.resolve({ username: 'ada', password: 'saved' }),
    );
    exchange.offer(known);
    await expect(
      exchange.askSignIn('username-password'),
    ).resolves.toMatchObject({ password: 'saved' });
    expect(told()).toEqual([]);

    const again = exchange.askSignIn('username-password', {
      problem: 'key',
    });
    say({ type: 'sign-in', username: 'ada', password: 'typed' });
    await expect(again).resolves.toMatchObject({ password: 'typed' });
    expect(known).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['username-password', { username: 'ada' }],
    ['username-password', { password: 'x' }],
    ['password', { username: 'ada', privateKey: 'k' }],
    ['password', null],
  ] as const)('asks for %s with only %j known', async (fields, known) => {
    const { exchange, told } = start();
    exchange.offer(() => Promise.resolve(known));
    void exchange.askSignIn(fields).catch(() => undefined);
    await jest.advanceTimersByTimeAsync(0);
    expect(told()).toEqual([{ type: 'sign-in-needed', fields }]);
  });

  it('prefers what the browser sent', async () => {
    const { exchange, say } = start();
    const known = jest.fn();
    exchange.offer(known);
    say({ type: 'sign-in', username: 'ada', password: 'typed' });
    await expect(
      exchange.askSignIn('username-password'),
    ).resolves.toMatchObject({ password: 'typed' });
    expect(known).not.toHaveBeenCalled();
  });

  it('asks for the sign-in and hands over the answer', async () => {
    const { exchange, say, told } = start();

    const asked = exchange.askSignIn('username-password');
    expect(told()).toEqual([
      { type: 'sign-in-needed', fields: 'username-password' },
    ]);
    say({ type: 'sign-in', username: 'ada', password: 'secret' });

    await expect(asked).resolves.toMatchObject({
      username: 'ada',
      password: 'secret',
    });
  });

  it('takes a sign-in that came before it was asked for', async () => {
    const { exchange, say, told } = start();

    say({ type: 'sign-in', password: 'secret' });

    await expect(exchange.askSignIn('password')).resolves.toMatchObject({
      password: 'secret',
    });
    expect(told()).toEqual([]);
  });

  it('asks the questions of a server', async () => {
    const { exchange, say, told } = start();

    const asked = exchange.askAnswers(question);
    expect(told()).toEqual([{ type: 'prompts', ...question }]);
    say({ type: 'answers', answers: ['123456'] });

    await expect(asked).resolves.toEqual(['123456']);
  });

  it('keeps the newest size of the terminal', () => {
    const { exchange, say, ended } = start();

    say({ type: 'resize', cols: 80, rows: 24 });
    say({ type: 'resize', cols: 120, rows: 40 });

    expect(exchange.terminalSize).toEqual({ cols: 120, rows: 40 });
    expect(ended()).toBeNull();
  });

  it('lets go of the socket when it is ready, and tells whether the way is encrypted', () => {
    const { socket, exchange, told, ended } = start();

    exchange.ready(true);
    expect(socket.listenerCount('message')).toBe(0);
    socket.receive('for the next reader');

    expect(told()).toEqual([{ type: 'ready', encrypted: true }]);
    expect(ended()).toBeNull();
    expect(jest.getTimerCount()).toBe(0);
  });

  it.each<[string, (exchange: ReturnType<typeof start>) => void]>([
    ['a binary message', ({ socket }) => socket.receive('RFB 003.008\n')],
    ['no JSON', ({ socket }) => socket.receive('sign-in', false)],
    ['an unknown message', ({ say }) => say({ type: 'ready' })],
    [
      'a field that does not belong',
      ({ say }) => say({ type: 'sign-in', host: 'x' }),
    ],
    [
      'a message that is too long',
      ({ socket }) =>
        socket.receive(
          `{"type":"sign-in"}${' '.repeat(signInLimits.frameBytes)}`,
          false,
        ),
    ],
    [
      'answers that nobody asked for',
      ({ say }) => say({ type: 'answers', answers: [] }),
    ],
    [
      'an acknowledgement of nothing',
      ({ say }) => say({ type: 'ack', bytes: 1 }),
    ],
    [
      'a second sign-in',
      ({ say }) => {
        say({ type: 'sign-in', password: 'one' });
        say({ type: 'sign-in', password: 'two' });
      },
    ],
  ])('ends for %s without repeating it', (_label, act) => {
    const started = start();

    act(started);

    expect(started.ended()).toBe('protocol_error');
    expect(started.exchange.signal.reason).toEqual(
      new ConsoleFailure('protocol_error'),
    );
    expect(started.socket.texts).toEqual([]);
    expect(() => started.exchange.ready(true)).toThrow(ConsoleFailure);
  });

  it('ends for another number of answers than questions', async () => {
    const { exchange, say, ended } = start();
    const asked = exchange.askAnswers(question);

    say({ type: 'answers', answers: ['1', '2'] });

    await expect(asked).rejects.toBeInstanceOf(ConsoleFailure);
    expect(ended()).toBe('protocol_error');
  });

  it('gives a server 15 seconds and a person 2 minutes', async () => {
    const { exchange, say, ended } = start();
    jest.advanceTimersByTime(signInLimits.connectingMs - 1);
    expect(ended()).toBeNull();

    const asked = exchange.askSignIn('password');
    jest.advanceTimersByTime(signInLimits.personMs - 1);
    expect(ended()).toBeNull();
    say({ type: 'sign-in', password: 'secret' });
    await asked;

    jest.advanceTimersByTime(signInLimits.connectingMs - 1);
    expect(ended()).toBeNull();
    jest.advanceTimersByTime(1);
    expect(ended()).toBe('upstream_failed');
  });

  it('ends as idle when the person does not answer', async () => {
    const { exchange, ended } = start();
    const asked = exchange.askSignIn('password');

    jest.advanceTimersByTime(signInLimits.personMs);

    await expect(asked).rejects.toBeInstanceOf(ConsoleFailure);
    expect(ended()).toBe('idle');
  });

  it('takes silence for a refusal while a server decides on credentials', () => {
    const { exchange, ended } = start();
    exchange.failsAs = 'sign_in_refused';

    jest.advanceTimersByTime(signInLimits.connectingMs);

    expect(ended()).toBe('sign_in_refused');
  });

  it('ends with the reason of the session before any other', async () => {
    const { session, exchange } = start();
    const asked = exchange.askSignIn('password');

    session.abort('revoked');

    await expect(asked).rejects.toBe('revoked');
    expect(exchange.reasonOf(new ConsoleFailure('sign_in_refused'))).toBe(
      'revoked',
    );
  });

  it('knows the reason of a failure that has one', () => {
    const { exchange } = start();

    expect(exchange.reasonOf(new ConsoleFailure('identity_changed'))).toBe(
      'identity_changed',
    );
    expect(exchange.reasonOf(new Error('socket hang up'))).toBe(
      'upstream_failed',
    );
  });
});
