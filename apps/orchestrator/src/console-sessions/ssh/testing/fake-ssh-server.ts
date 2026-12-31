import type { Socket } from 'node:net';
import { type Duplex, duplexPair } from 'node:stream';
import {
  type AuthContext,
  type Connection,
  type PseudoTtyInfo,
  Server,
  type ServerChannel,
  utils,
  type WindowChangeInfo,
} from 'ssh2';
import type { FakeSftpFiles } from './fake-sftp-files';
import { hostKeyFingerprint } from '../ssh-host-keys';

export interface TestHostKey {
  private: string;
  fingerprint: string;
}

export const testHostKey = (type: 'ed25519' | 'rsa' = 'ed25519') => {
  const pair =
    type === 'rsa'
      ? utils.generateKeyPairSync('rsa', { bits: 2048 })
      : utils.generateKeyPairSync('ed25519');
  const key = utils.parseKey(pair.public);
  if (key instanceof Error) throw key;
  return {
    private: pair.private,
    fingerprint: hostKeyFingerprint(key.getPublicSSH()),
  };
};

/** What ssh2 sends a client with. A test replaces it to break the protocol. */
export interface ClientProtocol {
  /** Asks something that the client has to answer. */
  ping(): void;
  serviceAccept(name: string): void;
  /** The methods that wait for an answer. ssh2 answers no other. */
  _authsQueue: string[];
  authSuccess(): void;
  channelOpenConfirm(
    recipient: number,
    sender: number,
    window: number,
    packetSize: number,
  ): void;
  channelEOF(channel: number): void;
  channelExtData(channel: number, data: Buffer, type: number): void;
}

/** Lets in, with `methods` as what is left to try, or not. */
export type Authenticate = (context: AuthContext) => void;

/** Takes one password and nothing else. */
export const passwordOnly =
  (password: string): Authenticate =>
  (context) => {
    if (context.method === 'password' && context.password === password) {
      context.accept();
    } else {
      context.reject(['password']);
    }
  };

/**
 * The two ends of a connection. Bytes arrive in a later turn, as on a network:
 * ssh2 does not expect an answer while it is still writing the question.
 */
const connection = (): [Duplex, Duplex] => {
  const ends = duplexPair();
  for (const end of ends) {
    const write = end._write.bind(end);
    end._write = (chunk, encoding, callback) => {
      setImmediate(() => write(chunk, encoding, callback));
    };
  }
  return ends;
};

/**
 * An SSH server in memory that opens shells. A shell does nothing by itself:
 * the test writes to `shell` and ends it.
 */
export class FakeSshServer {
  /** The methods that clients tried, in order. */
  readonly methods: string[] = [];
  /** Everything a session asked for besides its shell. */
  readonly requests: string[] = [];
  /** The client's ends, oldest first. */
  readonly connections: Duplex[] = [];
  terminal: PseudoTtyInfo | null = null;
  readonly resizes: WindowChangeInfo[] = [];
  shell: ServerChannel | null = null;
  /** What it was asked to run instead of a shell. */
  command: string | null = null;
  /** What it serves over SFTP. Null refuses that. */
  files: FakeSftpFiles | null = null;
  /** What the client typed. */
  typed = '';
  /** The last connection's. */
  protocol: ClientProtocol | null = null;
  /** The last connection, on which the server can open channels to the client. */
  client: Connection | null = null;
  /** Lets every client in before it tried any method. */
  letsInUnasked = false;
  /** Called with every connection's, before a client signs in. */
  onProtocol: (protocol: ClientProtocol) => void = () => undefined;
  private readonly server: Server;

  constructor(hostKeys: readonly TestHostKey[], authenticate: Authenticate) {
    this.server = new Server(
      { hostKeys: hostKeys.map((key) => key.private) },
      (client) => {
        const { _protocol: protocol } = client as unknown as {
          _protocol: ClientProtocol;
        };
        this.protocol = protocol;
        this.client = client;
        this.onProtocol(protocol);
        const { serviceAccept } = protocol;
        protocol.serviceAccept = (name) => {
          serviceAccept.call(protocol, name);
          if (!this.letsInUnasked) return;
          (client as unknown as { authenticated: boolean }).authenticated =
            true;
          protocol._authsQueue.push('none');
          protocol.authSuccess();
        };
        client.on('error', () => undefined);
        client.on('authentication', (context) => {
          this.methods.push(context.method);
          authenticate(context);
        });
        client.on('session', (acceptSession) => {
          const session = acceptSession();
          session.on('pty', (accept, _reject, info) => {
            this.terminal = info;
            accept?.();
          });
          session.on('window-change', (_accept, _reject, info) => {
            this.resizes.push(info);
          });
          session.on('sftp', (accept, reject) => {
            this.requests.push('sftp');
            if (this.files) this.files.serve(accept());
            else reject?.();
          });
          for (const name of ['auth-agent', 'x11', 'env']) {
            session.on(name as 'x11', () => this.requests.push(name));
          }
          const open = (shell: ServerChannel) => {
            shell.on('data', (chunk: Buffer) => {
              this.typed += chunk.toString();
            });
            this.shell = shell;
          };
          session.on('shell', (accept) => open(accept()));
          session.on('exec', (accept, _reject, { command }) => {
            this.command = command;
            open(accept());
          });
        });
      },
    );
  }

  /** A connection to its port. */
  connect(): Duplex {
    const [client, server] = connection();
    server.on('error', () => undefined);
    this.connections.push(client);
    this.server.injectSocket(server as unknown as Socket);
    return client;
  }
}
