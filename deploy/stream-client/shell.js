// The page of the stream origin, which Rebroid's console shows in a frame. It
// loads the pinned Selkies client and passes messages between the two, because
// the client listens only to its own origin. Nothing a container sent becomes
// part of this page. The names of the client are those of Selkies 2.3.1, from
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

const isConsoleOrigin = (origin, hosts) => {
  const [, host] = /^https:\/\/([^/]+?)(?::\d+)?$/.exec(origin) ?? [];
  return hosts.includes(host);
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
  // It copies the ticket to a cookie, and the console's port shares its cookies.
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

/**
 * A duplicated tab brings the id that the client keeps for its tab. A container
 * gives the screen to the newest client of an id, so the two tabs would take it
 * from each other for ever. Without an id the client makes a new one.
 */
const forgetTab = (page) => {
  try {
    page.sessionStorage.removeItem('selkies_tab_id');
  } catch {
    // A browser that keeps nothing has no id to forget.
  }
};

/** Runs the page in `page`, a window. */
export const startShell = (page) => {
  const { document, location, parent } = page;
  // The client replaces it with one that reloads the page on a 401.
  const fetch = page.fetch.bind(page);

  const setHash = (hash) => page.history.replaceState(null, '', location.pathname + hash);
  // A reload keeps the address, and in it the ticket the page had before.
  setHash('');

  // Opened in a tab, as to accept the certificate of this address.
  if (parent === page) {
    const language = page.navigator.language.startsWith('pl') ? 'pl' : 'en';
    document.querySelector(`p[lang="${language}"]`).hidden = false;
    return;
  }

  const namedHosts = document
    .querySelector('meta[name="rebroid-console-hosts"]')
    .content.toLowerCase()
    .split(' ')
    .filter(Boolean);
  const consoleHosts = namedHosts.length > 0 ? namedHosts : [location.hostname];

  let consoleOrigin;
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
    if (clientLoaded) page.postMessage(message, location.origin);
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
    forgetTab(page);
    const script = document.createElement('script');
    script.type = 'module';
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

  const open = (message, origin) => {
    if (ticket) {
      setHash('');
      location.reload();
      return;
    }
    if (typeof message.ticket !== 'string' || !ticketPattern.test(message.ticket)) return;
    ({ ticket } = message);
    consoleOrigin = origin;
    setHash(`#token=${ticket}`);
    const options = isObject(message.options) ? message.options : {};
    pass('settings', options);
    setSound(options);
    loadClient();
    watchSession()
      .catch(() => 'connection_lost')
      .then(end);
  };

  const hearConsole = (message, origin) => {
    if (message.type === 'open') open(message, origin);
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
    if (source === parent && isConsoleOrigin(origin, consoleHosts)) hearConsole(data, origin);
    else if (source === page && origin === location.origin) hearClient(data);
  });
  page.addEventListener('focus', reportFocus);

  // The console's origin is not known yet, and this says nothing about anyone.
  parent.postMessage({ type: 'ready' }, '*');
};

if (globalThis.window) startShell(window);
