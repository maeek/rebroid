import { Readable } from 'node:stream';
import { machineFileLimits } from '@rebroid/core/contracts/machine-file-values';
import type {
  MachineFile,
  MachineFiles,
  MachineUpload,
} from '@rebroid/core/contracts/machine-files';
import type { Client, FileEntryWithStats, SFTPWrapper, Stats } from 'ssh2';
import {
  fileFailure,
  fileNotFound,
  filesUnsupported,
  tooManyTransfers,
} from './ssh-file-errors';

/** How long the computer may take for one answer. */
const answerMs = 30_000;
/** What every SFTP server takes in one request. */
const partBytes = 32 * 1024;
/** Requests that wait for an answer at once, so that a far computer is not slow. */
const partsAhead = 8;
const maxTransfers = 4;
/** Names that are tried for a file whose own is taken. */
const maxNames = 100;
/** SFTP says so at the end of a folder. */
const endOfFile = 1;

export interface SshFileContent {
  body: Readable;
  /** Null where the computer does not know it, as for a file that it makes while it is read. */
  bytes: number | null;
}

/** Asks the computer something and waits for its answer, but not for ever. */
const answerOf = <T>(
  ask: (done: (error: Error | null | undefined, value: T) => void) => void,
): Promise<T> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error('The SFTP server did not answer.')),
      answerMs,
    );
    const fail = (error: unknown) => {
      clearTimeout(timer);
      reject(error as Error);
    };
    try {
      ask((error, value) => {
        if (error) {
          fail(error);
          return;
        }
        clearTimeout(timer);
        resolve(value);
      });
    } catch (error) {
      fail(error);
    }
  });

const isName = (name: unknown): name is string =>
  typeof name === 'string' &&
  name !== '' &&
  name !== '.' &&
  name !== '..' &&
  // eslint-disable-next-line no-control-regex
  !/[\0-\x1f\x7f/]/.test(name);

/** The path of something in the home folder, which is empty where that is the root. */
const pathTo = (home: string, ...names: string[]) =>
  `${home}/${names.filter(Boolean).join('/')}`;

/** `report.pdf` as `report (1).pdf`. */
const numbered = (name: string, number: number) => {
  if (number === 0) return name;
  const dot = name.lastIndexOf('.');
  const end = dot > 0 ? dot : name.length;
  return `${name.slice(0, end)} (${number})${name.slice(end)}`;
};

const entryOf = (name: string, stats: Stats): MachineFile | null => {
  const isFolder = stats.isDirectory();
  // Reading a device or a pipe can wait for ever.
  if (!isFolder && !stats.isFile()) return null;
  return {
    name,
    kind: isFolder ? 'folder' : 'file',
    bytes: isFolder ? null : (stats.size ?? null),
    modifiedAt: stats.mtime
      ? new Date(stats.mtime * 1_000).toISOString()
      : null,
  };
};

const isHidden = ({ name }: MachineFile) => name.startsWith('.');

/** Folders first, and hidden ones after the others of their kind. */
const inOrder = (one: MachineFile, other: MachineFile) =>
  Number(one.kind !== 'folder') - Number(other.kind !== 'folder') ||
  Number(isHidden(one)) - Number(isHidden(other)) ||
  one.name.localeCompare(other.name, 'en', { numeric: true });

/**
 * The home folder of the account that signed in, over SFTP on the same
 * connection as its terminal. The channel opens with the first request. The
 * computer decides what the account may read and write: a link in the folder
 * can lead out of it, as in the terminal.
 */
export class SshFiles {
  /** Called whenever something is transferred. */
  onUse: () => void = () => undefined;
  private channel: Promise<{ sftp: SFTPWrapper; home: string }> | null = null;
  private transfers = 0;

  constructor(private readonly client: Client) {}

  /** What a folder holds. An empty path is the home folder. */
  async list(path: string): Promise<MachineFiles> {
    return this.asking(async (sftp, home) => {
      this.onUse();
      const handle = await answerOf<Buffer>((done) =>
        sftp.opendir(pathTo(home, path), done),
      );
      try {
        const { found, truncated } = await this.read(sftp, handle);
        const entries = await Promise.all(
          found.map(({ filename, attrs }) =>
            this.describe(sftp, pathTo(home, path, filename), filename, attrs),
          ),
        );
        return {
          entries: entries.filter((entry) => entry !== null).sort(inOrder),
          truncated,
        };
      } finally {
        this.close(sftp, handle);
      }
    });
  }

  private async read(sftp: SFTPWrapper, handle: Buffer) {
    const found: FileEntryWithStats[] = [];
    for (;;) {
      let more: FileEntryWithStats[];
      try {
        more = await answerOf<FileEntryWithStats[]>((done) =>
          sftp.readdir(handle, done),
        );
      } catch (error) {
        if ((error as { code?: unknown }).code !== endOfFile) throw error;
        more = [];
      }
      // A server that has no more says so, and one that repeats nothing for ever is no better.
      if (more.length === 0) return { found, truncated: false };
      found.push(...more.filter(({ filename }) => isName(filename)));
      if (found.length > machineFileLimits.entries) {
        return {
          found: found.slice(0, machineFileLimits.entries),
          truncated: true,
        };
      }
    }
  }

  /** Follows a link. One that leads nowhere is left out. */
  private async describe(
    sftp: SFTPWrapper,
    path: string,
    name: string,
    attrs: Stats,
  ) {
    if (!attrs.isSymbolicLink()) return entryOf(name, attrs);
    try {
      return entryOf(
        name,
        await answerOf<Stats>((done) => sftp.stat(path, done)),
      );
    } catch {
      return null;
    }
  }

  /** Opens a file to read it. The caller destroys the body when nobody wants it any more. */
  async open(path: string): Promise<SshFileContent> {
    const end = this.start();
    try {
      return await this.asking(async (sftp, home) => {
        const full = pathTo(home, path);
        const stats = await answerOf<Stats>((done) => sftp.stat(full, done));
        if (!stats.isFile()) throw fileNotFound();
        const handle = await answerOf<Buffer>((done) =>
          sftp.open(full, 'r', done),
        );
        // A file that the computer makes while it is read has no size.
        const bytes = stats.size || null;
        const body = Readable.from(this.contentOf(sftp, handle, bytes), {
          objectMode: false,
        });
        body.once('close', () => {
          this.close(sftp, handle);
          end();
        });
        return { body, bytes };
      });
    } catch (error) {
      end();
      throw error;
    }
  }

  private async *contentOf(
    sftp: SFTPWrapper,
    handle: Buffer,
    bytes: number | null,
  ) {
    const size = bytes ?? Infinity;
    const ahead: { wanted: number; answer: Promise<Buffer> }[] = [];
    let asked = 0;
    for (;;) {
      while (ahead.length < partsAhead && asked < size) {
        const wanted = Math.min(partBytes, size - asked);
        const answer = this.readPart(sftp, handle, asked, wanted);
        // Whoever takes it sees that it failed, and after the first failure nobody does.
        answer.catch(() => undefined);
        ahead.push({ wanted, answer });
        asked += wanted;
      }
      const next = ahead.shift();
      if (!next) return;
      const part = await next.answer;
      this.onUse();
      if (part.length > 0) yield part;
      if (part.length === next.wanted) continue;
      if (bytes === null) return;
      throw new Error('The file became shorter.');
    }
  }

  /** Reads until it has all of it or the file ends, because a server may give less than it was asked for. */
  private async readPart(
    sftp: SFTPWrapper,
    handle: Buffer,
    from: number,
    wanted: number,
  ) {
    const part = Buffer.allocUnsafe(wanted);
    let has = 0;
    while (has < wanted) {
      const rest = part.subarray(has);
      const count = await answerOf<number>((done) =>
        sftp.read(handle, rest, 0, rest.length, from + has, done),
      );
      if (!count) break;
      has += count;
    }
    return part.subarray(0, has);
  }

  /** Writes a new file into a folder. Nothing is overwritten: where the name is taken, the file gets a number. */
  async store(
    path: string,
    name: string,
    content: AsyncIterable<Buffer>,
  ): Promise<MachineUpload> {
    const end = this.start();
    try {
      return await this.asking(async (sftp, home) => {
        const pathOf = (as: string) => pathTo(home, path, as);
        const file = await this.create(sftp, pathOf, name);
        try {
          await this.write(sftp, file.handle, content);
          // Some servers only say here that the disk is full.
          await answerOf<void>((done) =>
            sftp.close(file.handle, (error) => done(error, undefined)),
          );
        } catch (error) {
          this.close(sftp, file.handle);
          this.remove(sftp, pathOf(file.name));
          throw error;
        }
        return { name: file.name };
      });
    } finally {
      end();
    }
  }

  private async create(
    sftp: SFTPWrapper,
    pathOf: (name: string) => string,
    wanted: string,
  ) {
    for (let number = 0; ; number += 1) {
      const name = numbered(wanted, number);
      const path = pathOf(name);
      try {
        const handle = await answerOf<Buffer>((done) =>
          sftp.open(path, 'wx', done),
        );
        return { name, handle };
      } catch (error) {
        // SFTP has no code of its own for a name that is taken.
        const taken = number < maxNames && (await this.has(sftp, path));
        if (!taken) throw error;
      }
    }
  }

  private async has(sftp: SFTPWrapper, path: string) {
    try {
      await answerOf<Stats>((done) => sftp.lstat(path, done));
      return true;
    } catch {
      return false;
    }
  }

  private async write(
    sftp: SFTPWrapper,
    handle: Buffer,
    content: AsyncIterable<Buffer>,
  ) {
    const written: Promise<unknown>[] = [];
    let at = 0;
    for await (const chunk of content) {
      for (let from = 0; from < chunk.length; from += partBytes) {
        const part = chunk.subarray(from, from + partBytes);
        const position = at;
        const answer = answerOf<void>((done) =>
          sftp.write(handle, part, 0, part.length, position, (error) =>
            done(error, undefined),
          ),
        );
        // As for a part that is read.
        answer.catch(() => undefined);
        written.push(answer);
        at += part.length;
        if (written.length >= partsAhead) await written.shift();
        this.onUse();
      }
    }
    await Promise.all(written);
  }

  // ---- the channel ----

  /** Counts a transfer. Returns how to end it, which may be called twice. */
  private start() {
    if (this.transfers >= maxTransfers) throw tooManyTransfers();
    this.transfers += 1;
    let isOver = false;
    return () => {
      if (!isOver) this.transfers -= 1;
      isOver = true;
    };
  }

  private async asking<T>(
    ask: (sftp: SFTPWrapper, home: string) => Promise<T>,
  ): Promise<T> {
    this.channel ??= this.connect();
    const { sftp, home } = await this.channel;
    try {
      return await ask(sftp, home);
    } catch (error) {
      throw fileFailure(error);
    }
  }

  private async connect() {
    let sftp: SFTPWrapper | undefined;
    try {
      const opened = await answerOf<SFTPWrapper>((done) =>
        this.client.sftp(done),
      );
      sftp = opened;
      sftp.once('close', () => {
        this.channel = null;
      });
      const home = await answerOf<string>((done) => opened.realpath('.', done));
      return { sftp, home: home.replace(/\/+$/, '') };
    } catch (error) {
      this.channel = null;
      sftp?.end();
      throw filesUnsupported(error);
    }
  }

  /** Nobody waits for it: the computer closes everything with the connection. */
  private close(sftp: SFTPWrapper, handle: Buffer) {
    answerOf<void>((done) =>
      sftp.close(handle, (error) => done(error, undefined)),
    ).catch(() => undefined);
  }

  private remove(sftp: SFTPWrapper, path: string) {
    answerOf<void>((done) =>
      sftp.unlink(path, (error) => done(error, undefined)),
    ).catch(() => undefined);
  }
}
