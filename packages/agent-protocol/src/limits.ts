/** The numbers both ends of an agent connection share. ADR-0010 has the design. */

const KIB = 1024;
const MIB = 1024 * KIB;

/** Where Rebroid takes the WebSockets of agents, on the origin of its console. */
export const AGENT_PATH = "/host-agents/connect";
/** One message of such a WebSocket. A sender writes a few TLS records at a time. */
export const MAX_FRAME_BYTES = 512 * KIB;

export const PROTOCOL_VERSION = 1;
/** The versions the orchestrator accepts. */
export const SUPPORTED_PROTOCOLS = { min: 1, max: 1 } as const;

/** About 17 MB/s for one stream over a round trip of 60 ms. */
export const STREAM_WINDOW = 1 * MIB;
/** For consoles, where a larger window only holds older pictures. About 8 MB/s at 60 ms. */
export const LIVE_STREAM_WINDOW = 512 * KIB;
export const MAX_STREAMS = 64;
/** Room for every stream, so paused consoles cannot take the window from the others. */
export const CONNECTION_WINDOW = 64 * MIB;
/** In MB, as Node's `maxSessionMemory` counts. Its default of 10 refuses new streams once windows this large fill. */
export const MAX_SESSION_MEMORY = 128;

/** Fits the snapshot of about 1,000 machines. */
export const MAX_MESSAGE_BYTES = 4 * MIB;
/** What one message may hold, counted before parsing. Twice as many held the event loop for about half a second. */
export const MAX_JSON_VALUES = 100_000;
/** The reply to `agent.hello`. */
export const MAX_HELLO_BYTES = 1 * KIB;
/** The reply to `agent.describe`: room for about 1,000 operations. */
export const MAX_DESCRIPTION_BYTES = 64 * KIB;
/** What a connection may send before it is let in, besides replies. */
export const MAX_JOINING_BYTES = 64 * KIB;
/** Connections for one host from one network. An agent that connects again every second makes fewer. */
export const MAX_JOINS_PER_MINUTE = 120;
/** Unfinished replies of one session together. */
export const MAX_UNREAD_BYTES = 32 * MIB;
/** One line of a feed. */
export const MAX_LINE_BYTES = 256 * KIB;
export const MAX_FEED_BYTES_PER_MINUTE = 16 * MIB;
/**
 * What belongs to no reply, line or stream, such as HTTP/2's own frames. For
 * all connections of a host. What paused consoles have not read yet counts as
 * well, hence the window.
 */
export const MAX_OVERHEAD_BYTES_PER_MINUTE = CONNECTION_WINDOW + 16 * MIB;
/** What a shorter line counts, because each one costs its reader the same. */
export const MIN_LINE_COST_BYTES = 256;
/** An agent ends a feed whose reader is further behind. */
export const MAX_FEED_BACKLOG_BYTES = 8 * MIB;
/** The input of a duplex or upload travels in a header. */
export const MAX_STREAM_INPUT_BYTES = 8 * KIB;
/** The one line each end sends during an enrolment. */
export const MAX_ENROLMENT_LINE_BYTES = 4 * KIB;

export const PING_EVERY_MS = 10_000;
export const PING_TIMEOUT_MS = 15_000;
