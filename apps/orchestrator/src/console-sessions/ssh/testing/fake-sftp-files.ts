import type { Attributes, SFTPWrapper } from 'ssh2';
import { utils } from 'ssh2';

const { STATUS_CODE } = utils.sftp;
const folderMode = 0o040755;
const fileMode = 0o100644;
const linkMode = 0o120777;
const pipeMode = 0o010644;

export type FakeEntry =
  Buffer | 'folder' | 'pipe' | 'forbidden' | { link: string };

/** The files of a computer, by their whole path. The home folder is `/home/ada`. */
export class FakeSftpFiles {
  /** What a read gives at most. A server may give less than it was asked for. */
  maxRead = Infinity;
  /** Requests that write are refused from this position on. */
  fullAt = Infinity;
  /** Called with the server's end, instead of serving anything. */
  onServe: ((sftp: SFTPWrapper) => void) | null = null;
  readonly entries: Map<string, FakeEntry>;
  /** The handles that are open. */
  readonly open = new Map<
    number,
    { path: string; listed: number; names: string[] }
  >();
  private last = 0;

  constructor(entries: Record<string, FakeEntry>) {
    this.entries = new Map(
      Object.entries({ '/home/ada': 'folder', ...entries }),
    );
  }

  private attributesOf(entry: FakeEntry): Attributes {
    const modes = { folder: folderMode, pipe: pipeMode, forbidden: fileMode };
    const mode = () => {
      if (Buffer.isBuffer(entry)) return fileMode;
      return typeof entry === 'string' ? modes[entry] : linkMode;
    };
    const size = Buffer.isBuffer(entry) ? entry.length : 0;
    return {
      mode: mode(),
      size,
      uid: 0,
      gid: 0,
      atime: 0,
      mtime: 1_800_000_000,
    };
  }

  private follow(path: string): [string, FakeEntry | undefined] {
    const plain = path.replace(/(.)\/+$/, '$1');
    const entry = this.entries.get(plain);
    if (typeof entry === 'object' && 'link' in entry)
      return this.follow(entry.link);
    return [plain, entry];
  }

  serve(sftp: SFTPWrapper) {
    sftp.on('error', () => undefined);
    if (this.onServe) {
      this.onServe(sftp);
      return;
    }
    const opened = (id: number, path: string, names: string[] = []) => {
      this.last += 1;
      this.open.set(this.last, { path, listed: 0, names });
      const handle = Buffer.alloc(4);
      handle.writeUInt32BE(this.last);
      sftp.handle(id, handle);
    };
    const handleOf = (handle: Buffer) => this.open.get(handle.readUInt32BE());
    const stat = (id: number, entry: FakeEntry | undefined) => {
      if (entry === undefined) sftp.status(id, STATUS_CODE.NO_SUCH_FILE);
      else sftp.attrs(id, this.attributesOf(entry));
    };
    sftp.on('REALPATH', (id) =>
      sftp.name(id, [
        {
          filename: '/home/ada',
          longname: '',
          attrs: this.attributesOf('folder'),
        },
      ]),
    );
    sftp.on('STAT', (id, path) => stat(id, this.follow(path)[1]));
    sftp.on('LSTAT', (id, path) => stat(id, this.entries.get(path)));
    sftp.on('OPENDIR', (id, asked) => {
      const [path, entry] = this.follow(asked);
      if (entry !== 'folder') {
        sftp.status(id, STATUS_CODE.NO_SUCH_FILE);
        return;
      }
      const names = [...this.entries.keys()]
        .filter((other) => other.slice(0, other.lastIndexOf('/')) === path)
        .map((other) => other.slice(path.length + 1));
      opened(id, path, ['.', '..', ...names]);
    });
    sftp.on('READDIR', (id, handle) => {
      const folder = handleOf(handle);
      const names = folder?.names.splice(0, 100) ?? [];
      if (!folder || names.length === 0) {
        sftp.status(id, STATUS_CODE.EOF);
        return;
      }
      sftp.name(
        id,
        names.map((filename) => ({
          filename,
          longname: filename,
          attrs: this.attributesOf(
            this.entries.get(`${folder.path}/${filename}`) ?? 'folder',
          ),
        })),
      );
    });
    sftp.on('OPEN', (id, asked, flags) => {
      const [path, entry] = this.follow(asked);
      if (entry === 'forbidden') {
        sftp.status(id, STATUS_CODE.PERMISSION_DENIED);
        return;
      }
      const creates = (flags & utils.sftp.OPEN_MODE.CREAT) !== 0;
      if (creates === (entry !== undefined)) {
        sftp.status(
          id,
          creates ? STATUS_CODE.FAILURE : STATUS_CODE.NO_SUCH_FILE,
        );
        return;
      }
      if (creates) this.entries.set(path, Buffer.alloc(0));
      opened(id, path);
    });
    sftp.on('READ', (id, handle, offset, length) => {
      const entry = this.entries.get(handleOf(handle)?.path ?? '');
      const part = Buffer.isBuffer(entry)
        ? entry.subarray(offset, offset + Math.min(length, this.maxRead))
        : Buffer.alloc(0);
      if (part.length > 0) sftp.data(id, part);
      else sftp.status(id, STATUS_CODE.EOF);
    });
    sftp.on('WRITE', (id, handle, offset, data) => {
      const path = handleOf(handle)?.path ?? '';
      if (offset + data.length > this.fullAt) {
        sftp.status(id, STATUS_CODE.FAILURE);
        return;
      }
      const old = this.entries.get(path) as Buffer;
      const next = Buffer.alloc(Math.max(old.length, offset + data.length));
      old.copy(next);
      data.copy(next, offset);
      this.entries.set(path, next);
      sftp.status(id, STATUS_CODE.OK);
    });
    sftp.on('REMOVE', (id, path) => {
      sftp.status(
        id,
        this.entries.delete(path) ? STATUS_CODE.OK : STATUS_CODE.NO_SUCH_FILE,
      );
    });
    sftp.on('CLOSE', (id, handle) => {
      this.open.delete(handle.readUInt32BE());
      sftp.status(id, STATUS_CODE.OK);
    });
  }
}
