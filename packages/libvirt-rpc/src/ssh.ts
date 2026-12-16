import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { Duplex } from "node:stream";
import { connect, type ConnectOptions, type LibvirtClient } from "./client";

/** libvirt's default system socket, used by the `nc` fallback. */
const DEFAULT_SOCKET = "/var/run/libvirt/libvirt-sock";
const DEFAULT_READ_ONLY_SOCKET = "/var/run/libvirt/libvirt-sock-ro";
/** Keeps the end of ssh's stderr for the error when it exits. */
const STDERR_LIMIT = 4096;

export interface SshTarget {
  /** Host name or `ssh_config` alias. */
  host: string;
  port?: number;
  user?: string;
  /** Private key file (`ssh -i`). */
  identityFile?: string;
  /** The ssh executable. Defaults to `ssh` on `PATH`. */
  command?: string;
  /** More ssh arguments, placed before the host, such as `["-o", "ConnectTimeout=10"]`. */
  extraArgs?: readonly string[];
  /**
   * The daemon socket on the remote host for the `nc` fallback. Defaults to
   * `/var/run/libvirt/libvirt-sock` (`libvirt-sock-ro` when read-only).
   */
  socketPath?: string;
}

/**
 * Connects through the system `ssh` client, as `qemu+ssh://` does: the remote
 * host runs `virt-ssh-helper <uri>` (libvirt 6.8+) or, without it,
 * `nc -U <socket>`, and the RPC protocol flows over ssh's stdio. The
 * operator's ssh configuration, keys and known hosts apply; ssh runs with
 * `BatchMode=yes`, so it never prompts.
 *
 * If ssh cannot start or exits, the connection ends with
 * `ConnectionClosedError` whose message carries the exit status and the end
 * of ssh's stderr.
 */
export async function connectSsh(
  target: SshTarget,
  options: ConnectOptions,
): Promise<LibvirtClient> {
  if (target.host === "" || target.host.startsWith("-")) {
    throw new RangeError(`invalid ssh host "${target.host}"`);
  }
  const child = spawn(target.command ?? "ssh", sshArguments(target, options), {
    stdio: ["pipe", "pipe", "pipe"],
  });
  return connect(new SshProcessDuplex(child), options);
}

function sshArguments(target: SshTarget, options: ConnectOptions): string[] {
  const args = ["-T", "-e", "none", "-o", "BatchMode=yes"];
  if (target.port !== undefined) args.push("-p", String(target.port));
  if (target.user !== undefined) args.push("-l", target.user);
  if (target.identityFile !== undefined) args.push("-i", target.identityFile);
  args.push(...(target.extraArgs ?? []), "--", target.host);
  args.push(`sh -c ${shellQuote(remoteScript(target, options))}`);
  return args;
}

/** The same probe as libvirt's `virNetClientSSHHelperCommand` in auto mode. */
function remoteScript(target: SshTarget, options: ConnectOptions): string {
  const socket =
    target.socketPath ??
    (options.readOnly ? DEFAULT_READ_ONLY_SOCKET : DEFAULT_SOCKET);
  const helper = `virt-ssh-helper${options.readOnly ? " -r" : ""} ${shellQuote(options.uri)}`;
  return [
    `if command -v virt-ssh-helper >/dev/null 2>&1; then exec ${helper}; fi`,
    // Debian's netcat needs -q0 to exit when its input closes.
    `if nc -q 2>&1 | grep "requires an argument" >/dev/null 2>&1; then ARG=-q0; else ARG=; fi`,
    `exec nc $ARG -U ${shellQuote(socket)}`,
  ].join("; ");
}

const shellQuote = (value: string): string =>
  `'${value.replaceAll("'", `'\\''`)}'`;

/**
 * ssh's stdout and stdin as one Duplex. When ssh fails to start or exits,
 * the Duplex is destroyed with an error describing it, so the connection ends
 * with that error as the cause. Destroying the Duplex stops ssh.
 */
class SshProcessDuplex extends Duplex {
  readonly #child: ChildProcessWithoutNullStreams;
  #stderr = "";

  constructor(child: ChildProcessWithoutNullStreams) {
    super();
    this.#child = child;
    child.stdout.on("data", (chunk: Buffer) => {
      if (!this.push(chunk)) child.stdout.pause();
    });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (text: string) => {
      this.#stderr = (this.#stderr + text).slice(-STDERR_LIMIT);
    });
    // Pipe errors (EPIPE after ssh exits) are reported through 'close'.
    child.stdin.on("error", () => undefined);
    child.stdout.on("error", () => undefined);
    child.on("error", (error) => this.destroy(error));
    child.on("close", (code, signal) => {
      if (this.destroyed) return;
      const status = code === null ? `signal ${signal}` : `code ${code}`;
      const stderr = this.#stderr.trim();
      this.destroy(
        new Error(`ssh exited with ${status}${stderr ? `: ${stderr}` : ""}`),
      );
    });
  }

  override _read(): void {
    this.#child.stdout.resume();
  }

  override _write(
    chunk: Buffer,
    _encoding: BufferEncoding,
    callback: (error?: Error | null) => void,
  ): void {
    this.#child.stdin.write(chunk, () => callback());
  }

  override _final(callback: (error?: Error | null) => void): void {
    this.#child.stdin.end(() => callback());
  }

  override _destroy(
    error: Error | null,
    callback: (error?: Error | null) => void,
  ): void {
    if (this.#child.exitCode === null && this.#child.signalCode === null) {
      this.#child.kill();
    }
    callback(error);
  }
}
