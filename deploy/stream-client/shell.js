// The page that shows the screen of a container, which Rebroid's console has in a
// frame. The edge sends it sandboxed, so although it comes from the console's
// address it has an origin of its own that no other page shares: no cookies, no
// storage and no way into the console. It loads the pinned Selkies client and
// passes messages between the two. Nothing a container sent becomes part of this
// page. The names of the client are those of Selkies 2.3.1, from
// web/selkies-web-core in its source.
//
// The console sends:
//   { type: 'open', ticket, options }    answers 'ready', once per page: a second
//                                        one only reloads the page, which then
//                                        says 'ready' again. options: bitrate,
//                                        framerate, encoder, volume and muted,
//                                        each optional
//   { type: 'settings', bitrate, framerate, encoder }    Mbit/s, frames a second
//   { type: 'volume', value }            from 0 to 1
//   { type: 'mute', value }
//   { type: 'keyboard' }                 shows the keyboard of a phone
//   { type: 'resolution', width, height }    null for both follows the frame
//   { type: 'clipboard', text }
//   { type: 'upload', files }            File objects: only the page that was
//                                        clicked may open a file picker
// and receives:
//   { type: 'ready' }
//   { type: 'connected' }                the first picture is there
//   { type: 'focused' }                  the screen got the focus, or had it when it
//                                        connected: the console may answer with the
//                                        clipboard of this device
//   { type: 'stats', fps, latencyMs, bandwidthMbps }    each second; null is unknown
//   { type: 'clipboard', text }          the client cuts it after 262,144 characters
//   { type: 'clipboard_rejected' }       text of the console was too large to send
//   { type: 'uploaded', name, error }    null, 'too_large' or 'failed'
//   { type: 'ended', reason }            why the orchestrator closed the session,
//                                        'connection_lost' or 'client_failed'

const ticketPattern = /^[\w-]{43}$/;
const reasonPattern = /^[a-z_]{1,40}$/;
const encoders = ['h264enc', 'jpeg'];
// The client sends text in pieces of 16 KiB, so this protects the workspace and
// not the connection.
const maxSentClipboardBytes = 380 * 1024;
const maxClipboardLength = 1024 * 1024;
const maxUploadBytes = 64 * 1024 * 1024;

const isObject = (value) => typeof value === 'object' && value !== null;
const isBetween = (value, least, most) =>
  typeof value === 'number' && value >= least && value <= most;
const isWholeBetween = (value, least, most) =>
  Number.isInteger(value) && isBetween(value, least, most);
const isSentWhole = (text) =>
  text.length <= maxSentClipboardBytes &&
  new TextEncoder().encode(text).length <= maxSentClipboardBytes;
const measured = (value) => (Number.isFinite(value) && value >= 0 ? value : null);

// What the client is told for each message of the console; null for one it must
// not get.
const clientMessages = {
  settings: ({ bitrate, framerate, encoder }) => {
    // In kbit/s, and the client drops what follows a decimal point.
    const settings = {
      ...(isBetween(bitrate, 0.5, 16) && { video_bitrate: Math.round(bitrate * 1000) }),
      ...(isWholeBetween(framerate, 5, 60) && { framerate }),
      ...(encoders.includes(encoder) && { encoder }),
    };
    return Object.keys(settings).length > 0 ? { type: 'settings', settings } : null;
  },
  keyboard: () => ({ type: 'showVirtualKeyboard' }),
  resolution: ({ width, height }) => {
    if (width === null && height === null) return { type: 'resetResolutionToWindow' };
    return isWholeBetween(width, 320, 7680) && isWholeBetween(height, 200, 4320)
      ? { type: 'setManualResolution', width, height }
      : null;
  },
  clipboard: ({ text }) =>
    typeof text === 'string' && isSentWhole(text) ? { type: 'clipboardUpdateFromUI', text } : null,
};

/** What the client keeps lasts as long as the page: a sandboxed one has no storage. */
const memoryStorage = () => {
  const kept = new Map();
  return {
    get length() {
      return kept.size;
    },
    key: (index) => [...kept.keys()][index] ?? null,
    getItem: (key) => kept.get(String(key)) ?? null,
    setItem: (key, value) => void kept.set(String(key), String(value)),
    removeItem: (key) => void kept.delete(String(key)),
    clear: () => kept.clear(),
  };
};

/**
 * Lets the client work without an origin. It sends itself messages and checks
 * that they name the origin in the address, which those of a sandboxed page do
 * not, so the browser would drop them. These come from the page itself.
 */
const replaceOrigin = (page) => {
  for (const name of ['localStorage', 'sessionStorage'])
    Object.defineProperty(page, name, { value: memoryStorage() });
  const { port1, port2 } = new page.MessageChannel();
  port1.onmessage = ({ data }) =>
    page.dispatchEvent(
      new page.MessageEvent('message', { data, origin: page.location.origin, source: page }),
    );
  page.postMessage = (message) => port2.postMessage(message);
};

/**
 * Keeps the client from what it does by itself on a page of its own. The
 * container decides what the client is told, so this must not depend on the
 * settings the container was started with.
 */
const restrictClient = (page) => {
  const { document, navigator } = page;
  // It posts its statistics to the parent window, for its own origin only. In a
  // frame that is the console, which would never get them.
  page.parent = page;
  // WebRTC would connect to servers that the container names.
  page.__SELKIES_STREAMING_MODE__ = 'websockets';
  // It copies the ticket to a cookie, and a sandboxed page may not name them.
  Object.defineProperty(document, 'cookie', { get: () => '', set() {} });
  // It writes to the clipboard whatever the container copies, and in Chromium
  // reads it for the container each time the page gets the focus. The console
  // does both, when the person wants it. A write must not fail as NotAllowedError:
  // the client would try it again later, and drop every paste until then.
  const refuseWrite = () => Promise.reject(new Error('Only the console writes to the clipboard.'));
  const refuseRead = () =>
    Promise.reject(new DOMException('Only the console reads the clipboard.', 'NotAllowedError'));
  if (navigator.clipboard)
    Object.assign(navigator.clipboard, {
      read: refuseRead,
      readText: refuseRead,
      write: refuseWrite,
      writeText: refuseWrite,
    });
  document.execCommand = () => false;
  // In Chromium it also reads the clipboard on Ctrl+V and keeps the browser from
  // pasting, unless it may not read. Then it takes the text of the paste event,
  // as in the other browsers, and that needs no permission.
  const { permissions } = navigator;
  if (!permissions) return;
  const query = permissions.query.bind(permissions);
  permissions.query = async (descriptor) =>
    descriptor?.name === 'clipboard-read'
      ? Object.assign(new EventTarget(), { state: 'denied' })
      : query(descriptor);
};

/** Runs the page in `page`, a window. */
export const startShell = (page) => {
  const { document, location, parent } = page;
  // The client replaces it with one that reloads the page on a 401.
  const fetch = page.fetch.bind(page);

  const setHash = (hash) => page.history.replaceState(null, '', location.pathname + hash);
  // A reload keeps the address, and in it the ticket the page had before.
  setHash('');

  // Opened in a tab, where no console would answer.
  if (parent === page) return;

  // The console has the address of this page, and only it may answer or be told.
  const consoleOrigin = location.origin;
  let ticket;
  let clientLoaded = false;
  let connected = false;
  let ended = false;
  let statsTimer;
  let uploads = Promise.resolve();
  const sound = { volume: 1, muted: false };
  const waiting = [];
  const session = new AbortController();

  const report = (message) => {
    if (!ended) parent.postMessage(message, consoleOrigin);
  };

  const end = (reason) => {
    if (ended) return;
    report({ type: 'ended', reason });
    ended = true;
    clearTimeout(statsTimer);
    session.abort();
    setHash('');
  };

  const tellClient = (message) => {
    if (clientLoaded) page.postMessage(message);
    else waiting.push(message);
  };

  const pass = (type, values) => {
    const message = Object.hasOwn(clientMessages, type) && clientMessages[type](values);
    if (message) tellClient(message);
  };

  const setSound = ({ volume, muted }) => {
    if (isBetween(volume, 0, 1)) sound.volume = volume;
    if (typeof muted === 'boolean') sound.muted = muted;
    if (clientLoaded) tellSound();
  };

  // Setting the volume also ends the client's mute.
  const tellSound = () =>
    tellClient(
      sound.muted ? { type: 'setMute', value: true } : { type: 'setVolume', value: sound.volume },
    );

  const askForStats = () => {
    // The client forgets this until its sound runs, and does not say when it does.
    tellSound();
    tellClient({ type: 'getStats' });
    statsTimer = setTimeout(askForStats, connected ? 1000 : 250);
  };

  const loadClient = () => {
    restrictClient(page);
    replaceOrigin(page);
    const script = document.createElement('script');
    script.type = 'module';
    // Without cookies.
    script.crossOrigin = 'anonymous';
    script.src = 'selkies-core.js';
    script.addEventListener('load', () => {
      clientLoaded = true;
      for (const message of waiting.splice(0)) tellClient(message);
      if (ended) return;
      // Without this it measures nothing.
      tellClient({ type: 'statsOpen', open: true });
      askForStats();
    });
    script.addEventListener('error', () => end('client_failed'));
    document.body.append(script);
  };

  const request = (path, options) =>
    fetch(path, {
      ...options,
      headers: { ...options.headers, authorization: `Bearer ${ticket}` },
      cache: 'no-store',
      credentials: 'omit',
      signal: session.signal,
    });

  // The answer stays open as long as the session and ends with its close reason.
  const watchSession = async () => {
    const response = await request('api/session', { method: 'GET' });
    if (!response.ok) return 'connection_lost';
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let tail = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      tail = (tail + value).slice(-200);
    }
    const reason = tail.trimEnd().split('\n').at(-1);
    return reasonPattern.test(reason) ? reason : 'connection_lost';
  };

  const upload = async (file) => {
    if (file.size > maxUploadBytes) return 'too_large';
    try {
      const response = await request('api/upload', {
        method: 'POST',
        headers: {
          'content-type': 'application/octet-stream',
          'x-upload-path': encodeURIComponent(file.name),
        },
        body: file,
      });
      return response.ok ? null : 'failed';
    } catch {
      return 'failed';
    }
  };

  const open = (message) => {
    if (ticket) {
      setHash('');
      location.reload();
      return;
    }
    if (typeof message.ticket !== 'string' || !ticketPattern.test(message.ticket)) return;
    ({ ticket } = message);
    setHash(`#token=${ticket}`);
    const options = isObject(message.options) ? message.options : {};
    pass('settings', options);
    setSound(options);
    loadClient();
    watchSession()
      .catch(() => 'connection_lost')
      .then(end);
  };

  const hearConsole = (message) => {
    if (message.type === 'open') open(message);
    else if (!ticket || ended) return;
    else if (message.type === 'upload' && Array.isArray(message.files)) {
      // One at a time, in the order they were chosen.
      for (const file of message.files.filter((value) => value instanceof page.File))
        uploads = uploads.then(async () => {
          const error = await upload(file);
          report({ type: 'uploaded', name: file.name, error });
        });
    } else if (message.type === 'volume') setSound({ volume: message.value });
    else if (message.type === 'mute') setSound({ muted: message.value });
    else if (
      message.type === 'clipboard' &&
      typeof message.text === 'string' &&
      !isSentWhole(message.text)
    )
      report({ type: 'clipboard_rejected' });
    else pass(message.type, message);
  };

  // Before the first picture the client may still have no connection for text.
  const reportFocus = () => {
    if (connected && document.hasFocus()) report({ type: 'focused' });
  };

  const hearClient = ({ type, data, text, secret }) => {
    if (!clientLoaded || ended) return;
    if (type === 'stats' && isObject(data)) {
      // Null until the first second is measured.
      const latest = isObject(data.latest) ? data.latest : {};
      const fps = measured(latest.fps);
      if (!connected && (fps || measured(data.clientFps))) {
        connected = true;
        report({ type: 'connected' });
        reportFocus();
      }
      if (connected)
        report({
          type: 'stats',
          fps,
          latencyMs: measured(latest.rtt_ms),
          bandwidthMbps: measured(latest.mbps),
        });
    } else if (
      type === 'clipboardContentUpdate' &&
      // It only says that there is one, with an empty text.
      secret !== true &&
      typeof text === 'string' &&
      text.length <= maxClipboardLength
    )
      report({ type: 'clipboard', text });
  };

  page.addEventListener('message', ({ source, origin, data }) => {
    if (!isObject(data)) return;
    if (source === parent && origin === consoleOrigin) hearConsole(data);
    else if (source === page && origin === location.origin) hearClient(data);
  });
  page.addEventListener('focus', reportFocus);

  parent.postMessage({ type: 'ready' }, consoleOrigin);
};

if (globalThis.window) startShell(window);
