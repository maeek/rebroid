// The messages between the console, this page and the Selkies client, with a
// window made of plain objects. Run with `node --test deploy/stream-client/shell.test.mjs`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { startShell } from './shell.js';

const ticket = 'T'.repeat(43);
const otherTicket = 'U'.repeat(43);
const consoleOrigin = 'https://rebroid.example:3443';
const streamOrigin = 'https://rebroid.example:3444';

/** Lets promises settle that wait for nothing but each other. */
const settle = () => sleep(20);

const startPage = (t, { hosts = '', framed = true, language = 'en-GB', fetch } = {}) => {
  const toConsole = [];
  const toClient = [];
  const requests = [];
  const scripts = [];
  const hashes = [];
  const texts = { en: { hidden: true }, pl: { hidden: true } };
  let listener;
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
  const page = {
    File,
    navigator: { language },
    location: {
      origin: streamOrigin,
      hostname: 'rebroid.example',
      pathname: '/w/5f0c1d2e-0000-4000-8000-000000000001/',
      reload: () => (reloads += 1),
    },
    history: { replaceState: (_state, _title, url) => hashes.push(url.split('#')[1] ?? '') },
    document: {
      querySelector: (selector) => {
        if (selector.startsWith('meta')) return { content: hosts };
        return texts[/lang="(\w+)"/.exec(selector)[1]];
      },
      createElement: () => new EventTarget(),
      body: { append: (script) => scripts.push(script) },
    },
    fetch: async (path, options) => {
      requests.push({ path, options });
      if (fetch) return fetch(path, options);
      return path === 'api/session' ? new Response(sessionBody) : new Response(null);
    },
    postMessage: (message, origin) => toClient.push({ message, origin }),
    addEventListener: (_type, listen) => (listener = listen),
  };
  page.parent = framed
    ? { postMessage: (message, origin) => toConsole.push({ message, origin }) }
    : page;
  startShell(page);

  const fromConsole = (data, { source = page.parent, origin = consoleOrigin } = {}) =>
    listener({ source, origin, data });
  const fromClient = (data) => listener({ source: page, origin: streamOrigin, data });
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
    texts,
    fromConsole,
    fromClient,
    loadClient,
    endSession: (text) => endSession(text),
    reloads: () => reloads,
    reports: () => toConsole.map(({ message }) => message),
    told: () => toClient.map(({ message }) => message).filter(({ type }) => type !== 'getStats'),
    open: (options) => {
      fromConsole({ type: 'open', ticket, options });
      loadClient();
    },
  };
};

test('says that it is ready and loads nothing before it has a ticket', (t) => {
  const shell = startPage(t);
  assert.deepEqual(shell.toConsole, [{ message: { type: 'ready' }, origin: '*' }]);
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
});

test('hears the console only: right window, HTTPS and the same host name', (t) => {
  const shell = startPage(t);
  const open = { type: 'open', ticket };
  for (const from of [
    { source: {} },
    { source: null },
    { source: shell.page },
    { origin: 'http://rebroid.example:3443' },
    { origin: 'https://evil.example' },
    { origin: 'https://rebroid.example.evil.example' },
    { origin: 'https://evil.example:3443' },
    { origin: 'https://sub.rebroid.example' },
    { origin: 'null' },
    { origin: '' },
  ])
    shell.fromConsole(open, from);
  assert.equal(shell.scripts.length, 0);
  shell.fromConsole(open, { origin: 'https://rebroid.example' });
  assert.equal(shell.scripts.length, 1);
});

test('hears the names the edge wrote, and no longer its own', (t) => {
  const shell = startPage(t, { hosts: 'Console.example 127.0.0.1' });
  shell.fromConsole({ type: 'open', ticket }, { origin: 'https://rebroid.example:3443' });
  shell.fromConsole({ type: 'open', ticket }, { origin: 'https://other.example' });
  assert.equal(shell.scripts.length, 0);
  shell.fromConsole({ type: 'open', ticket }, { origin: 'https://console.example' });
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

test('answers only the origin that opened it', (t) => {
  const shell = startPage(t);
  shell.open();
  shell.fromClient({ type: 'stats', data: { clientFps: 30 } });
  assert.deepEqual(
    [...new Set(shell.toConsole.slice(1).map(({ origin }) => origin))],
    [consoleOrigin],
  );
});

test('tells the client the options once it is loaded, on its own origin', (t) => {
  const shell = startPage(t);
  shell.fromConsole({
    type: 'open',
    ticket,
    options: { bitrate: 1.5, framerate: 15, encoder: 'h264enc', volume: 0.5, muted: true },
  });
  assert.deepEqual(shell.toClient, []);
  shell.loadClient();
  assert.deepEqual(shell.told(), [
    { type: 'settings', settings: { video_bitrate: 1.5, framerate: 15, encoder: 'h264enc' } },
    { type: 'setVolume', value: 0.5 },
    { type: 'setMute', value: true },
  ]);
  assert(shell.toClient.every(({ origin }) => origin === streamOrigin));
});

test('passes on valid values only', (t) => {
  const shell = startPage(t);
  shell.open();
  for (const message of [
    { type: 'settings', bitrate: 17, framerate: 30.5, encoder: 'x264enc; rm' },
    { type: 'settings', bitrate: '8', framerate: Infinity, encoder: null, command: 'x' },
    { type: 'volume', value: 1.1 },
    { type: 'volume', value: NaN },
    { type: 'mute', value: 'true' },
    { type: 'resolution', width: 1920 },
    { type: 'resolution', width: null, height: 1080 },
    { type: 'resolution', width: 1e6, height: 1080 },
    { type: 'clipboard', text: { toString: 'x' } },
    { type: 'clipboard', text: 'x'.repeat(380 * 1024 + 1) },
    { type: 'clipboard', text: 'ż'.repeat(200 * 1024) },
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

test('reports the first picture once, then what the client measured', (t) => {
  const shell = startPage(t);
  shell.open();
  shell.fromClient({ type: 'stats', data: { clientFps: 0 } });
  assert.deepEqual(shell.reports(), [{ type: 'ready' }]);
  shell.fromClient({
    type: 'stats',
    data: { clientFps: 58, network: { latency_ms: 12, bandwidth_mbps: 'much' }, host: 'secret' },
  });
  shell.fromClient({ type: 'stats', data: { clientFps: 0 } });
  assert.deepEqual(shell.reports().slice(1), [
    { type: 'connected' },
    { type: 'stats', fps: 58, latencyMs: 12, bandwidthMbps: null },
    { type: 'stats', fps: 0, latencyMs: null, bandwidthMbps: null },
  ]);
});

test('reports the clipboard as text and nothing else of the client', (t) => {
  const shell = startPage(t);
  shell.open();
  shell.fromClient({ type: 'clipboardContentUpdate', text: '<img src=x onerror=alert(1)>' });
  shell.fromClient({ type: 'clipboardContentUpdate', text: { html: 'x' } });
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

test('opened in a tab, it says what it is and hears nobody', (t) => {
  const shell = startPage(t, { framed: false, language: 'pl-PL' });
  assert.equal(shell.texts.pl.hidden, false);
  assert.equal(shell.texts.en.hidden, true);
  assert.equal(shell.toClient.length, 0);
});
