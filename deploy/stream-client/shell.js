// The page of the stream origin, which Rebroid's console shows in a frame. It
// loads the pinned Selkies client and passes messages between the two, because
// the client listens only to its own origin. Nothing a container sent becomes
// part of this page.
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
//   { type: 'stats', fps, latencyMs, bandwidthMbps }    each second; null is unknown
//   { type: 'clipboard', text }
//   { type: 'uploaded', name, error }    null, 'too_large' or 'failed'
//   { type: 'ended', reason }            why the orchestrator closed the session,
//                                        'connection_lost' or 'client_failed'

const ticketPattern = /^[\w-]{43}$/;
const reasonPattern = /^[a-z_]{1,40}$/;
const encoders = ['h264enc', 'jpeg'];
// The orchestrator ends a connection that sends more than 512 KiB in one message,
// and the client sends the clipboard as base64.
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
// not get. The names on the right are those of Selkies 2.3.1 and unconfirmed:
// they were written without its source at hand.
const clientMessages = {
  settings: ({ bitrate, framerate, encoder }) => {
    const settings = {
      ...(isBetween(bitrate, 0.5, 16) && { video_bitrate: bitrate }),
      ...(isWholeBetween(framerate, 5, 60) && { framerate }),
      ...(encoders.includes(encoder) && { encoder }),
    };
    return Object.keys(settings).length > 0 ? { type: 'settings', settings } : null;
  },
  volume: ({ value }) => (isBetween(value, 0, 1) ? { type: 'setVolume', value } : null),
  mute: ({ value }) => (typeof value === 'boolean' ? { type: 'setMute', value } : null),
  keyboard: () => ({ type: 'showVirtualKeyboard' }),
  resolution: ({ width, height }) => {
    if (width === null && height === null) return { type: 'resetResolutionToWindow' };
    return isWholeBetween(width, 320, 7680) && isWholeBetween(height, 200, 4320)
      ? { type: 'setManualResolution', width, height }
      : null;
  },
  clipboard: ({ text }) =>
    typeof text === 'string' && isSentWhole(text)
      ? { type: 'clipboardUpdateFromUI', text }
      : null,
};

const isConsoleOrigin = (origin, hosts) => {
  const [, host] = /^https:\/\/([^/]+?)(?::\d+)?$/.exec(origin) ?? [];
  return hosts.includes(host);
};

/** Runs the page in `page`, a window. */
export const startShell = (page) => {
  const { document, location, parent } = page;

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

  const askForStats = () => {
    tellClient({ type: 'getStats' });
    statsTimer = setTimeout(askForStats, connected ? 1000 : 250);
  };

  const loadClient = () => {
    const script = document.createElement('script');
    script.type = 'module';
    script.src = 'selkies-core.js';
    script.addEventListener('load', () => {
      clientLoaded = true;
      for (const message of waiting.splice(0)) tellClient(message);
      if (!ended) askForStats();
    });
    script.addEventListener('error', () => end('client_failed'));
    document.body.append(script);
  };

  const request = (path, options) =>
    page.fetch(path, {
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
    pass('volume', { value: options.volume });
    pass('mute', { value: options.muted });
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
    } else pass(message.type, message);
  };

  const hearClient = ({ type, data, text }) => {
    if (!clientLoaded || ended) return;
    if (type === 'stats' && isObject(data)) {
      const fps = measured(data.clientFps);
      if (!connected && fps) {
        connected = true;
        report({ type: 'connected' });
      }
      if (connected)
        report({
          type: 'stats',
          fps,
          latencyMs: measured(data.network?.latency_ms),
          bandwidthMbps: measured(data.network?.bandwidth_mbps),
        });
    } else if (
      type === 'clipboardContentUpdate' &&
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

  // The console's origin is not known yet, and this says nothing about anyone.
  parent.postMessage({ type: 'ready' }, '*');
};

if (globalThis.window) startShell(window);
