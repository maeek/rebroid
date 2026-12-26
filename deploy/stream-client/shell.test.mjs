// The messages between the console, this page and the Selkies client, with a
// window made of plain objects. Run with `node --test deploy/stream-client/shell.test.mjs`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { startShell } from './shell.js';

const ticket = 'T'.repeat(43);
const otherTicket = 'U'.repeat(43);
/** The page has the console's address, though not its origin: the edge sends it sandboxed. */
const consoleOrigin = 'https://rebroid.example:3443';

/** Lets promises settle that wait for nothing but each other. */
const settle = () => sleep(20);

const startPage = (t, { framed = true, fetch } = {}) => {
  const toConsole = [];
  const toClient = [];
  const requests = [];
  const scripts = [];
  const hashes = [];
  const listeners = {};
  let focused = false;
  let reloads = 0;
  let endSession;
  const sessionBody = new ReadableStream({
    start(controller) {
      endSession = (text) => {
        if (text) controller.enqueue(new TextEncoder().encode(text));
        controller.close();
      };
    },
  });
  const written = [];
  const writeText = async (text) => void written.push(text);
  const localReads = [];
  const readLocal = async () => void localReads.push('read');
  const page = {
    File,
    MessageEvent: class {
      constructor(type, init) {
        Object.assign(this, init, { type });
      }
    },
    MessageChannel: class {
      port1 = {};
      port2 = { postMessage: (data) => this.port1.onmessage({ data }) };
    },
    // As in a sandboxed page.
    get localStorage() {
      throw new Error('SecurityError');
    },
    get sessionStorage() {
      throw new Error('SecurityError');
    },
    navigator: {
      clipboard: { read: readLocal, readText: readLocal, write: writeText, writeText },
      permissions: { query: async ({ name }) => ({ name, state: 'granted' }) },
    },
    location: {
      origin: consoleOrigin,
      pathname: '/w/5f0c1d2e-0000-4000-8000-000000000001/',
      reload: () => (reloads += 1),
    },
    history: { replaceState: (_state, _title, url) => hashes.push(url.split('#')[1] ?? '') },
    document: {
      cookie: '',
      execCommand: () => true,
      hasFocus: () => focused,
      createElement: () => new EventTarget(),
      body: { append: (script) => scripts.push(script) },
    },
    fetch: async (path, options) => {
      requests.push({ path, options });
      if (fetch) return fetch(path, options);
      return path === 'api/session' ? new Response(sessionBody) : new Response(null);
    },
    postMessage: () => assert.fail('the browser drops what a sandboxed page sends to its address'),
    dispatchEvent: ({ data, origin, source }) =>
      toClient.push({ message: data, origin, fromPage: source === page }),
    addEventListener: (type, listen) => (listeners[type] = listen),
  };
  const consoleWindow = { postMessage: (message, origin) => toConsole.push({ message, origin }) };
  page.parent = framed ? consoleWindow : page;
  startShell(page);

  const fromConsole = (data, { source = consoleWindow, origin = consoleOrigin } = {}) =>
    listeners.message?.({ source, origin, data });
  const fromClient = (data) => listeners.message({ source: page, origin: consoleOrigin, data });
  const loadClient = () => scripts[0].dispatchEvent(new Event('load'));
  // Ends what the page keeps running, such as its timer.
  t.after(async () => {
    try {
      endSession();
    } catch {
      // The test ended the session itself.
    }
    await settle();
  });
  return {
    page,
    toConsole,
    toClient,
    requests,
    scripts,
    hashes,
    written,
    localReads,
    focus: () => {
      focused = true;
      listeners.focus();
    },
    fromConsole,
    fromClient,
    loadClient,
    endSession: (text) => endSession(text),
    reloads: () => reloads,
    reports: () => toConsole.map(({ message }) => message),
    told: () =>
      toClient
        .map(({ message }) => message)
        .filter(({ type }) => !['getStats', 'statsOpen', 'setVolume', 'setMute'].includes(type)),
    sound: () =>
      toClient
        .map(({ message }) => message)
        .filter(({ type }) => type === 'setVolume' || type === 'setMute')
        .at(-1),
    open: (options) => {
      fromConsole({ type: 'open', ticket, options });
      loadClient();
    },
  };
};

test('says that it is ready and loads nothing before it has a ticket', (t) => {
  const shell = startPage(t);
  assert.deepEqual(shell.toConsole, [{ message: { type: 'ready' }, origin: consoleOrigin }]);
  assert.equal(shell.scripts.length, 0);
  assert.equal(shell.requests.length, 0);
});

test('puts the ticket in the address before it loads the client', (t) => {
  const shell = startPage(t);
  shell.fromConsole({ type: 'open', ticket });
  assert.equal(shell.hashes.at(-1), `token=${ticket}`);
  assert.equal(shell.scripts.length, 1);
  assert.equal(shell.scripts[0].src, 'selkies-core.js');
  assert.equal(shell.scripts[0].type, 'module');
  assert.equal(shell.scripts[0].crossOrigin, 'anonymous');
});

test('hears the console only: right window and the address of this page', (t) => {
  const shell = startPage(t);
  const open = { type: 'open', ticket };
  for (const from of [
    { source: {} },
    { source: null },
    { source: shell.page },
    { origin: 'http://rebroid.example:3443' },
    { origin: 'https://rebroid.example' },
    { origin: 'https://rebroid.example:4443' },
    { origin: 'https://evil.example' },
    { origin: 'https://rebroid.example.evil.example' },
    { origin: 'https://evil.example:3443' },
    { origin: 'https://sub.rebroid.example' },
    { origin: 'null' },
    { origin: '' },
  ])
    shell.fromConsole(open, from);
  assert.equal(shell.scripts.length, 0);
  shell.fromConsole(open);
  assert.equal(shell.scripts.length, 1);
});

test('ignores a message or ticket of another shape', (t) => {
  const shell = startPage(t);
  for (const message of [
    null,
    'open',
    { type: 'open' },
    { type: 'open', ticket: [ticket] },
    { type: 'open', ticket: `${ticket}&x` },
    { type: 'open', ticket: 'short' },
    { type: 'toString' },
    { type: 'settings', bitrate: 8 },
  ])
    shell.fromConsole(message);
  assert.equal(shell.scripts.length, 0);
  assert.equal(shell.toClient.length, 0);
});

test('takes one ticket per page: a second open reloads it', (t) => {
  const shell = startPage(t);
  shell.open();
  shell.fromConsole({ type: 'open', ticket: otherTicket });
  assert.equal(shell.reloads(), 1);
  assert.equal(shell.scripts.length, 1);
  assert.equal(shell.hashes.at(-1), '');
});

test('forgets the ticket that a reload left in the address', (t) => {
  assert.deepEqual(startPage(t).hashes, ['']);
});

test('answers only the console', (t) => {
  const shell = startPage(t);
  shell.open();
  shell.fromClient({ type: 'stats', data: { latest: { fps: 30 } } });
  assert.deepEqual(
    [...new Set(shell.toConsole.map(({ origin }) => origin))],
    [consoleOrigin],
  );
});

test('tells the client the options once it is loaded, as a message of its own page', (t) => {
  const shell = startPage(t);
  shell.fromConsole({
    type: 'open',
    ticket,
    options: { bitrate: 1.5, framerate: 15, encoder: 'h264enc', volume: 0.5, muted: false },
  });
  assert.deepEqual(shell.toClient, []);
  shell.loadClient();
  assert.deepEqual(shell.told(), [
    { type: 'settings', settings: { video_bitrate: 1500, framerate: 15, encoder: 'h264enc' } },
  ]);
  assert.deepEqual(shell.sound(), { type: 'setVolume', value: 0.5 });
  assert(shell.toClient.every(({ origin, fromPage }) => origin === consoleOrigin && fromPage));
});

test('keeps the sound muted while its volume changes', (t) => {
  const shell = startPage(t);
  shell.open({ volume: 0.5, muted: true });
  assert.deepEqual(shell.sound(), { type: 'setMute', value: true });
  shell.fromConsole({ type: 'volume', value: 0.2 });
  assert.deepEqual(shell.sound(), { type: 'setMute', value: true });
  shell.fromConsole({ type: 'mute', value: false });
  assert.deepEqual(shell.sound(), { type: 'setVolume', value: 0.2 });
  shell.fromConsole({ type: 'volume', value: 1.1 });
  shell.fromConsole({ type: 'volume', value: NaN });
  shell.fromConsole({ type: 'mute', value: 'true' });
  assert.deepEqual(shell.sound(), { type: 'setVolume', value: 0.2 });
});

test('repeats the sound, which the client forgets until it plays', async (t) => {
  const shell = startPage(t);
  shell.open({ volume: 0.5, muted: true });
  shell.toClient.length = 0;
  await sleep(300);
  assert.deepEqual(shell.sound(), { type: 'setMute', value: true });
});

test('keeps from the client what it does by itself', async (t) => {
  const shell = startPage(t);
  const { page } = shell;
  shell.open();
  // It posts its statistics to its parent, for its own origin only.
  assert.equal(page.parent, page);
  assert.equal(page.__SELKIES_STREAMING_MODE__, 'websockets');
  page.document.cookie = `selkies_token=${ticket}`;
  assert.equal(page.document.cookie, '');
  await assert.rejects(page.navigator.clipboard.writeText('from the container'));
  await assert.rejects(page.navigator.clipboard.write([]));
  assert.equal(page.document.execCommand('copy'), false);
  assert.deepEqual(shell.written, []);
});

test('gives the client storage for as long as the page lasts', (t) => {
  const { page, open } = startPage(t);
  open();
  for (const storage of [page.localStorage, page.sessionStorage]) {
    // A duplicated tab must not bring the id that the client keeps for its tab.
    assert.equal(storage.getItem('selkies_tab_id'), null);
    storage.setItem('rate', 8);
    storage.setItem('mode', 'jpeg');
    assert.equal(storage.getItem('rate'), '8');
    assert.equal(storage.length, 2);
    assert.equal(storage.key(1), 'mode');
    assert.equal(storage.key(2), null);
    storage.removeItem('rate');
    assert.equal(storage.length, 1);
    storage.clear();
    assert.equal(storage.length, 0);
  }
  assert.notEqual(page.localStorage, page.sessionStorage);
});

test('lets the client send messages to itself, whatever origin it names', (t) => {
  const shell = startPage(t);
  shell.open();
  shell.toClient.length = 0;
  shell.page.postMessage({ type: 'videoFresh' }, consoleOrigin);
  assert.deepEqual(shell.toClient, [
    { message: { type: 'videoFresh' }, origin: consoleOrigin, fromPage: true },
  ]);
});

test('lets the client read the clipboard by a paste only', async (t) => {
  const { page, open, localReads } = startPage(t);
  open();
  const { clipboard, permissions } = page.navigator;
  await assert.rejects(clipboard.read(), { name: 'NotAllowedError' });
  await assert.rejects(clipboard.readText(), { name: 'NotAllowedError' });
  assert.deepEqual(localReads, []);
  // With this answer the client leaves Ctrl+V to the browser and takes the paste event.
  const status = await permissions.query({ name: 'clipboard-read' });
  assert.equal(status.state, 'denied');
  status.addEventListener('change', () => assert.fail('nothing changes it'));
  assert.equal((await permissions.query({ name: 'keyboard-lock' })).state, 'granted');
});

test('restricts the client in a browser without permissions to ask for', (t) => {
  const shell = startPage(t);
  delete shell.page.navigator.permissions;
  shell.open();
  assert.equal(shell.scripts.length, 1);
});

test('asks without the fetch that the client put in place', async (t) => {
  const shell = startPage(t);
  shell.open();
  shell.page.fetch = async () => assert.fail('the client saw the ticket');
  shell.fromConsole({ type: 'upload', files: [new File(['a'], 'a.txt')] });
  await settle();
  assert.deepEqual(shell.reports().at(-1), { type: 'uploaded', name: 'a.txt', error: null });
});

test('passes on valid values only', (t) => {
  const shell = startPage(t);
  shell.open();
  for (const message of [
    { type: 'settings', bitrate: 17, framerate: 30.5, encoder: 'x264enc; rm' },
    { type: 'settings', bitrate: '8', framerate: Infinity, encoder: null, command: 'x' },
    { type: 'resolution', width: 1920 },
    { type: 'resolution', width: null, height: 1080 },
    { type: 'resolution', width: 1e6, height: 1080 },
    { type: 'clipboard', text: { toString: 'x' } },
    { type: 'command', value: 'xterm' },
    { type: 'constructor' },
    { type: '__proto__' },
  ])
    shell.fromConsole(message);
  assert.deepEqual(shell.told(), []);
  for (const message of [
    { type: 'settings', framerate: 60, command: 'x' },
    { type: 'keyboard' },
    { type: 'resolution', width: 1920, height: 1080 },
    { type: 'resolution', width: null, height: null },
    { type: 'clipboard', text: '<b>hi</b>' },
  ])
    shell.fromConsole(message);
  assert.deepEqual(shell.told(), [
    { type: 'settings', settings: { framerate: 60 } },
    { type: 'showVirtualKeyboard' },
    { type: 'setManualResolution', width: 1920, height: 1080 },
    { type: 'resetResolutionToWindow' },
    { type: 'clipboardUpdateFromUI', text: '<b>hi</b>' },
  ]);
});

test('says that text is too large to send', (t) => {
  const shell = startPage(t);
  shell.open();
  for (const text of ['x'.repeat(380 * 1024 + 1), 'ż'.repeat(200 * 1024)])
    shell.fromConsole({ type: 'clipboard', text });
  assert.deepEqual(shell.told(), []);
  assert.deepEqual(shell.reports().slice(1), [
    { type: 'clipboard_rejected' },
    { type: 'clipboard_rejected' },
  ]);
  shell.fromConsole({ type: 'clipboard', text: 'x'.repeat(380 * 1024) });
  assert.equal(shell.told().length, 1);
  assert.equal(shell.reports().length, 3);
});

test('has the client measure', (t) => {
  const shell = startPage(t);
  shell.open();
  const types = shell.toClient.map(({ message }) => message.type);
  assert.equal(types.filter((type) => type === 'statsOpen').length, 1);
  assert(types.indexOf('statsOpen') < types.indexOf('getStats'));
});

test('reports the first picture once, then what the client measured', (t) => {
  const shell = startPage(t);
  shell.open();
  shell.fromClient({ type: 'stats', data: { clientFps: 0, latest: null } });
  shell.fromClient({ type: 'stats', data: { latest: { fps: 0 } } });
  assert.deepEqual(shell.reports(), [{ type: 'ready' }]);
  shell.fromClient({
    type: 'stats',
    data: { latest: { fps: 58, rtt_ms: 12, mbps: 'much' }, info: 'secret' },
  });
  shell.fromClient({ type: 'stats', data: { latest: { fps: 0, mbps: 3.5 } } });
  assert.deepEqual(shell.reports().slice(1), [
    { type: 'connected' },
    { type: 'stats', fps: 58, latencyMs: 12, bandwidthMbps: null },
    { type: 'stats', fps: 0, latencyMs: null, bandwidthMbps: 3.5 },
  ]);
});

test('says when the screen gets the focus, which is all the console needs to send text', (t) => {
  const shell = startPage(t);
  shell.focus();
  shell.open();
  shell.focus();
  assert.deepEqual(shell.reports(), [{ type: 'ready' }]);
  const picture = { type: 'stats', data: { clientFps: 30, latest: null } };
  shell.fromClient(picture);
  const focused = () => shell.reports().filter(({ type }) => type === 'focused');
  // It had the focus already.
  assert.deepEqual(focused(), [{ type: 'focused' }]);
  shell.focus();
  shell.fromClient(picture);
  assert.equal(focused().length, 2);
  assert.deepEqual(shell.localReads, []);
  assert.deepEqual(shell.told(), []);
});

test('says nothing of a focus that the screen does not have', (t) => {
  const shell = startPage(t);
  shell.open();
  shell.fromClient({ type: 'stats', data: { clientFps: 30, latest: null } });
  assert(shell.reports().every(({ type }) => type !== 'focused'));
});

test('reports the clipboard as text and nothing else of the client', (t) => {
  const shell = startPage(t);
  shell.open();
  shell.fromClient({ type: 'clipboardContentUpdate', text: '<img src=x onerror=alert(1)>' });
  shell.fromClient({ type: 'clipboardContentUpdate', text: { html: 'x' } });
  shell.fromClient({ type: 'clipboardContentUpdate', text: '', secret: true });
  shell.fromClient({ type: 'fileUpload', payload: {} });
  shell.fromClient({ type: 'open', ticket: otherTicket });
  assert.equal(shell.reloads(), 0);
  assert.deepEqual(shell.reports().slice(1), [
    { type: 'clipboard', text: '<img src=x onerror=alert(1)>' },
  ]);
});

test('ends with the last line of the session, once', async (t) => {
  const shell = startPage(t);
  shell.open();
  const [{ path, options }] = shell.requests;
  assert.equal(path, 'api/session');
  assert.equal(options.headers.authorization, `Bearer ${ticket}`);
  assert.equal(options.credentials, 'omit');
  shell.endSession('\n\n\nmachine_stopped\n');
  await settle();
  assert.deepEqual(shell.reports().slice(1), [{ type: 'ended', reason: 'machine_stopped' }]);
  assert.equal(shell.hashes.at(-1), '');

  shell.fromClient({ type: 'clipboardContentUpdate', text: 'late' });
  shell.fromConsole({ type: 'clipboard', text: 'late' });
  shell.focus();
  assert.equal(shell.reports().length, 2);
  assert.deepEqual(shell.told(), []);
  shell.fromConsole({ type: 'open', ticket: otherTicket });
  assert.equal(shell.reloads(), 1);
});

test('names only reasons of the orchestrator', async (t) => {
  for (const [text, reason] of [
    ['\n\n', 'connection_lost'],
    ['\n<b>stopped</b>', 'connection_lost'],
    [`\n${'a'.repeat(500)}`, 'connection_lost'],
    ['\nidle', 'idle'],
  ]) {
    const shell = startPage(t);
    shell.open();
    shell.endSession(text);
    await settle();
    assert.deepEqual(shell.reports().at(-1), { type: 'ended', reason });
  }
});

test('ends when the session cannot be watched or the client does not load', async (t) => {
  for (const fetch of [
    async () => new Response('no', { status: 403 }),
    async () => Promise.reject(new TypeError('offline')),
  ]) {
    const shell = startPage(t, { fetch });
    shell.open();
    await settle();
    assert.deepEqual(shell.reports().at(-1), { type: 'ended', reason: 'connection_lost' });
  }
  const shell = startPage(t);
  shell.fromConsole({ type: 'open', ticket });
  shell.scripts[0].dispatchEvent(new Event('error'));
  assert.deepEqual(shell.reports().at(-1), { type: 'ended', reason: 'client_failed' });
  assert.equal(shell.requests[0].options.signal.aborted, true);
});

test('uploads files with the ticket and reports each', async (t) => {
  const shell = startPage(t, {
    fetch: async (path, { body }) => {
      if (path === 'api/session') return new Response(new ReadableStream());
      return new Response(null, { status: body.name === 'refused.txt' ? 403 : 200 });
    },
  });
  t.after(() => shell.scripts[0].dispatchEvent(new Event('error')));
  shell.open();
  const large = new File([], 'large.iso');
  Object.defineProperty(large, 'size', { value: 64 * 1024 * 1024 + 1 });
  shell.fromConsole({ type: 'upload', files: 'all' });
  shell.fromConsole({
    type: 'upload',
    files: [new File(['a'], 'ż/1.txt'), { name: 'fake' }, large, new File(['b'], 'refused.txt')],
  });
  await settle();
  const uploads = shell.requests.filter(({ path }) => path === 'api/upload');
  assert.deepEqual(
    uploads.map(({ options }) => options.headers['x-upload-path']),
    ['%C5%BC%2F1.txt', 'refused.txt'],
  );
  assert(uploads.every(({ options }) => options.headers.authorization === `Bearer ${ticket}`));
  assert.deepEqual(shell.reports().slice(1), [
    { type: 'uploaded', name: 'ż/1.txt', error: null },
    { type: 'uploaded', name: 'large.iso', error: 'too_large' },
    { type: 'uploaded', name: 'refused.txt', error: 'failed' },
  ]);
});

test('opened in a tab, it hears nobody', (t) => {
  const shell = startPage(t, { framed: false });
  shell.fromConsole({ type: 'open', ticket });
  assert.equal(shell.toConsole.length, 0);
  assert.equal(shell.scripts.length, 0);
});
