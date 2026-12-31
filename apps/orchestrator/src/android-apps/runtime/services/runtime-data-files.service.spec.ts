import { describe, it, expect, beforeEach, vi, type Mock } from 'vitest';
import {
  ConflictException,
  ForbiddenException,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { PassThrough, Readable } from 'node:stream';
import sharp from 'sharp';
import { AndroidApplicationStatus } from '../../contracts/android-application-status';
import { GuestCommandFailedException } from '../../../device-runtime/contracts/device-guest-shell.port';
import { GuestFileReadLimitError } from '../../../device-runtime/contracts/device-guest-files.port';
import { InstanceAdmissionService } from '../../../instance-admission/instance-admission.service';
import { AndroidAppsRuntimeOperationGate } from '../../common/services/android-apps-runtime-operation-gate.service';
import { RuntimeDataFilesService } from './runtime-data-files.service';
import { RuntimeFilePreviewService } from './runtime-file-preview.service';
import { RuntimeUploadStreamService } from './runtime-upload-stream.service';

describe('RuntimeDataFilesService', () => {
  let archive: {
    copyFileIntoGuest: Mock;
    readGuestFile: Mock;
  };
  let exec: { runWithOutput: Mock };
  let service: RuntimeDataFilesService;
  let operations: AndroidAppsRuntimeOperationGate;
  let redroid: { privileged: boolean };
  let admission: InstanceAdmissionService;

  beforeEach(() => {
    redroid = { privileged: true };
    admission = new InstanceAdmissionService();
    archive = {
      copyFileIntoGuest: vi.fn(),
      readGuestFile: vi.fn(),
    };
    exec = {
      runWithOutput: vi.fn().mockResolvedValue({
        stdout: '',
        stderr: '',
        exitCode: 0,
      }),
    };
    const app = {
      id: 'app-1',
      containerId: 'container-1',
      status: AndroidApplicationStatus.Running,
    };
    const reconciler = { requireRunningById: vi.fn().mockResolvedValue(app) };
    operations = new AndroidAppsRuntimeOperationGate({} as never, {} as never);
    service = new RuntimeDataFilesService(
      archive as never,
      exec as never,
      reconciler as never,
      new RuntimeUploadStreamService(operations),
      new RuntimeFilePreviewService(archive as never),
      { getStored: vi.fn().mockResolvedValue(app) } as never,
      redroid as never,
      admission,
    );
  });

  it('prevents an upload from writing into a runtime being replaced', async () => {
    const request = Object.assign(Readable.from([]), { headers: {} });
    await operations.interrupt('app-1', async () => {
      await expect(service.uploadFile('app-1', request)).rejects.toThrow(
        'An Android runtime change is in progress.',
      );
    });
    expect(archive.copyFileIntoGuest).not.toHaveBeenCalled();
  });

  it('refuses an upload with the restore conflict once admission closes', async () => {
    await admission.close();
    await expect(
      service.uploadFile('app-1', uploadRequest()),
    ).rejects.toMatchObject({ response: { code: 'restore_in_progress' } });
    expect(exec.runWithOutput).not.toHaveBeenCalled();
    expect(archive.copyFileIntoGuest).not.toHaveBeenCalled();
  });

  const uploadRequest = () =>
    Object.assign(new PassThrough(), {
      headers: { 'content-type': 'multipart/form-data; boundary=boundary' },
    });
  const fileHeader =
    '--boundary\r\nContent-Disposition: form-data; name="file"; filename="notes.txt"\r\n\r\n';
  const fileEnd = '\r\n--boundary--\r\n';

  it('drains an admitted upload before the runtime can be removed', async () => {
    let start!: () => void;
    let finish!: () => void;
    const entered = new Promise<void>((resolve) => {
      start = resolve;
    });
    const cleanup = new Promise<void>((resolve) => {
      finish = resolve;
    });
    exec.runWithOutput.mockImplementation(async () => {
      start();
      await cleanup;
      return { stdout: '/data', stderr: '', exitCode: 0 };
    });
    const request = uploadRequest();
    const result = expect(service.uploadFile('app-1', request)).rejects.toThrow(
      'File upload was cancelled.',
    );
    request.write(fileHeader + 'hello');
    await entered;
    const remove = vi.fn();
    const removing = operations.interrupt('app-1', remove);
    try {
      await Promise.resolve();
      expect(remove).not.toHaveBeenCalled();
    } finally {
      finish();
      request.end(fileEnd);
      await Promise.all([result, removing]);
    }
    expect(remove).toHaveBeenCalledTimes(1);
    expect(archive.copyFileIntoGuest).not.toHaveBeenCalled();
  });

  it('interrupts a slow upload before its first file without waiting for the client', async () => {
    const request = uploadRequest();
    const result = expect(service.uploadFile('app-1', request)).rejects.toThrow(
      'File upload was cancelled.',
    );
    await operations.interrupt('app-1', async () => undefined);
    await result;
    request.end(fileHeader + 'late' + fileEnd);
    expect(exec.runWithOutput).not.toHaveBeenCalled();
    expect(archive.copyFileIntoGuest).not.toHaveBeenCalled();
  });

  const command = () =>
    (exec.runWithOutput.mock.calls.at(-1)?.[1] as string[] | undefined)?.[2];

  it('lists one directory level without recursively counting children', async () => {
    exec.runWithOutput.mockResolvedValue({
      stdout:
        [
          '81a4|12|999999999999999|/data/media/0/readme.txt',
          '41ed|4096|1700000000|/data/media/0/Pictures',
          '81a4|3|1700000000|/data/media/0/a|b\tc ',
          'a1ff|7|1700000000|/data/media/0/link',
          'c1ed|0|1700000000|/data/media/0/socket',
          'rest of a name with a line break',
        ].join('\n') + '\n',
      stderr: '',
      exitCode: 0,
    });

    const files = await service.listFiles('app-1', '/data/media/0');

    expect(files).toEqual([
      expect.objectContaining({
        name: 'Pictures',
        path: '/data/media/0/Pictures',
        type: 'directory',
        itemCount: null,
        sizeBytes: null,
        modifiedAt: '2023-11-14T22:13:20.000Z',
      }),
      expect.objectContaining({ name: 'a|b\tc ', type: 'file', sizeBytes: 3 }),
      expect.objectContaining({
        name: 'readme.txt',
        modifiedAt: null,
        type: 'file',
        sizeBytes: 12,
      }),
    ]);
    expect(command()).toContain('-mindepth 1 -maxdepth 1');
    // One process for many entries, not one for each.
    expect(command()).toContain('{} +');
    expect(command()).not.toContain('while');
  });

  it('creates, renames, and recursively deletes entries with quoted paths', async () => {
    const created = await service.createDirectory(
      'app-1',
      '/data/Documents',
      'Reports',
    );
    expect(created).toMatchObject({
      path: '/data/Documents/Reports',
      type: 'directory',
      itemCount: null,
    });
    expect(command()).toContain('mkdir "$target"');

    exec.runWithOutput.mockResolvedValueOnce({
      stdout: 'file\t1700000200\t42',
      stderr: '',
      exitCode: 0,
    });
    const renamed = await service.renameFile(
      'app-1',
      '/data/Documents/draft.txt',
      'final.txt',
    );
    expect(renamed).toMatchObject({
      path: '/data/Documents/final.txt',
      sizeBytes: 42,
    });
    expect(command()).toContain('mv "$source" "$target"');

    exec.runWithOutput.mockResolvedValueOnce({
      stdout: 'directory',
      stderr: '',
      exitCode: 0,
    });
    await expect(
      service.deleteFile('app-1', '/data/Documents/Reports'),
    ).resolves.toEqual({
      deleted: true,
      path: '/data/Documents/Reports',
      type: 'directory',
    });
    expect(command()).toContain('rm -rf "$source"');
  });

  it('rejects root mutations before invoking the container', async () => {
    await expect(service.deleteFile('app-1', '/data')).rejects.toBeInstanceOf(
      ConflictException,
    );
    await expect(
      service.renameFile('app-1', '/data/', 'renamed'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(exec.runWithOutput).not.toHaveBeenCalled();
  });

  it('keeps shared-storage callers inside /data/media/0 on a privileged device', async () => {
    const outside = [
      () => service.createDirectory('app-1', '/data', 'x', 'shared-storage'),
      () =>
        service.renameFile(
          'app-1',
          '/data/system/a.xml',
          'b.xml',
          'shared-storage',
        ),
      () => service.deleteFile('app-1', '/data/media/0', 'shared-storage'),
      () => service.deleteFile('app-1', '/data/media/01/a', 'shared-storage'),
    ];
    for (const attempt of outside) {
      await expect(attempt()).rejects.toBeInstanceOf(ForbiddenException);
    }
    expect(exec.runWithOutput).not.toHaveBeenCalled();

    await service.createDirectory(
      'app-1',
      '/data/media/0/Download',
      'Reports',
      'shared-storage',
    );
    expect(command()).toContain(
      "case \"$parent\" in '/data/media/0'|'/data/media/0'/*)",
    );
  });

  it('lets shared-storage callers change any data path on an unprivileged device', async () => {
    redroid.privileged = false;
    await service.createDirectory('app-1', '/data', 'x', 'shared-storage');
    expect(command()).toContain("case \"$parent\" in '/data'|'/data'/*)");
  });

  it.each([
    [41, 'symbolic links'],
    [43, 'already exists'],
  ])(
    'maps guarded runtime command conflicts (%s)',
    async (exitCode, message) => {
      exec.runWithOutput.mockRejectedValue(
        new GuestCommandFailedException({
          message: 'command failed',
          command: ['sh'],
          exitCode,
          stdout: null,
          stderr: null,
        }),
      );

      await expect(
        service.createDirectory('app-1', '/data', 'Documents'),
      ).rejects.toThrow(message);
    },
  );

  it('atomically publishes a non-overwrite upload from private staging', async () => {
    exec.runWithOutput.mockResolvedValueOnce({
      stdout: '/data/Documents',
      stderr: '',
      exitCode: 0,
    });

    const result = await service['storeRunningFileStream'](
      {
        id: 'app-1',
        containerId: 'container-1',
        status: AndroidApplicationStatus.Running,
      } as never,
      Readable.from([Buffer.from('payload')]),
      'report.txt',
      '/data/Documents',
      { overwrite: false, root: '/data' },
    );

    expect(archive.copyFileIntoGuest).toHaveBeenCalledWith(
      'container-1',
      expect.any(String),
      expect.stringMatching(/^\/data\/Documents\/\.rebroid-upload-[0-9a-f-]+$/),
      'report.txt',
    );
    const scripts = exec.runWithOutput.mock.calls.map(
      (call) => (call[1] as string[])[2],
    );
    expect(scripts[1]).toContain('mkdir -m 700 "$staging_dir"');
    expect(scripts[2]).toContain('ln "$staged" "$parent"');
    expect(scripts[2]).toContain('exit 43');
    expect(scripts[3]).toContain('rm -rf "$staging_dir"');
    expect(result).toMatchObject({
      uploaded: true,
      name: 'report.txt',
      path: '/data/Documents/report.txt',
      sizeBytes: 7,
    });
  });

  it('maps a finalization race to conflict and removes upload staging', async () => {
    exec.runWithOutput
      .mockResolvedValueOnce({
        stdout: '/data/Documents',
        stderr: '',
        exitCode: 0,
      })
      .mockResolvedValueOnce({
        stdout: '',
        stderr: '',
        exitCode: 0,
      })
      .mockRejectedValueOnce(
        new GuestCommandFailedException({
          message: 'target appeared before finalization',
          command: ['sh'],
          exitCode: 46,
          stdout: null,
          stderr: null,
        }),
      );

    await expect(
      service['storeRunningFileStream'](
        {
          id: 'app-1',
          containerId: 'container-1',
          status: AndroidApplicationStatus.Running,
        } as never,
        Readable.from([Buffer.from('payload')]),
        'report.txt',
        '/data/Documents',
        { overwrite: false, root: '/data' },
      ),
    ).rejects.toMatchObject({
      status: 409,
      response: { code: 'runtime_file_exists' },
    });

    expect(archive.copyFileIntoGuest).toHaveBeenCalledTimes(1);
    const cleanupCommand = (
      exec.runWithOutput.mock.calls.at(-1)?.[1] as string[] | undefined
    )?.[2];
    expect(cleanupCommand).toContain('rm -rf "$staging_dir"');
  });

  it('shares concurrent archive reads and caches the bounded WebP by file version', async () => {
    const source = await sharp({
      create: {
        width: 1600,
        height: 1200,
        channels: 3,
        background: '#336699',
      },
    })
      .png()
      .toBuffer();
    exec.runWithOutput.mockResolvedValue({
      stdout:
        '/data/Pictures/photo.png\t5|7|13|2026-11-12 10:00:00.012345678 +0000|2026-11-12 10:00:00.012345679 +0000',
      stderr: '',
      exitCode: 0,
    });
    archive.readGuestFile.mockResolvedValue(source);

    const preview = () =>
      service.previewFile('app-1', '/data/Pictures/photo.png');
    const [first, second] = await Promise.all([preview(), preview()]);
    const third = await preview();
    const metadata = await sharp(first.content).metadata();

    expect(metadata).toMatchObject({
      format: 'webp',
      width: 1280,
      height: 960,
    });
    expect(second.content).toBe(first.content);
    expect(third.content).toBe(first.content);
    expect(archive.readGuestFile).toHaveBeenCalledTimes(1);
    expect(archive.readGuestFile).toHaveBeenCalledWith(
      'container-1',
      '/data/Pictures/photo.png',
      { maximumBytes: 25 * 1024 * 1024 },
    );
    exec.runWithOutput.mockResolvedValue({
      stdout:
        '/data/Pictures/photo.png\t5|7|13|2026-11-12 10:00:00.012345678 +0000|2026-11-12 10:00:00.012345680 +0000',
    });
    await preview();
    expect(archive.readGuestFile).toHaveBeenCalledTimes(2);
  });

  it('rejects unsupported preview media', async () => {
    exec.runWithOutput.mockResolvedValue({
      stdout: '/data/document.txt\t1700000400',
      stderr: '',
      exitCode: 0,
    });
    archive.readGuestFile.mockResolvedValue(Buffer.from('not an image'));

    await expect(
      service.previewFile('app-1', '/data/document.txt'),
    ).rejects.toBeInstanceOf(UnsupportedMediaTypeException);
  });

  it('fences a preview already reading a file when a runtime mutation settles', async () => {
    const path = '/data/photo.png';
    exec.runWithOutput.mockImplementation(async (_id, args: string[]) => ({
      stdout: args[2].includes('mv "$source" "$target"')
        ? 'file\t1700000300\t13'
        : `${path}\t5|7|13|2026-11-12 10:00:00.012345678 +0000|2026-11-12 10:00:00.012345679 +0000`,
    }));
    let startRead!: () => void;
    const started = new Promise<void>((resolve) => {
      startRead = resolve;
    });
    let finishRead!: (content: Buffer) => void;
    archive.readGuestFile.mockImplementation(() => {
      startRead();
      return new Promise<Buffer>((resolve) => {
        finishRead = resolve;
      });
    });
    const rejected = expect(service.previewFile('app-1', path)).rejects.toThrow(
      'Runtime file changed',
    );
    await started;
    await service.renameFile('app-1', path, 'renamed.png');
    finishRead(Buffer.alloc(0));
    await rejected;
  });

  it('maps the archive read ceiling to a payload-too-large response', async () => {
    exec.runWithOutput.mockResolvedValue({
      stdout: '/data/large.png\t1700000500',
      stderr: '',
      exitCode: 0,
    });
    archive.readGuestFile.mockRejectedValue(
      new GuestFileReadLimitError(25 * 1024 * 1024),
    );

    await expect(
      service.previewFile('app-1', '/data/large.png'),
    ).rejects.toBeInstanceOf(PayloadTooLargeException);
  });

  it('rejects an oversized runtime download before base64 encoding', async () => {
    const path = '/data/large.bin';
    const maximumBytes = 25 * 1024 * 1024;
    exec.runWithOutput.mockResolvedValue({
      stdout: path,
      stderr: '',
      exitCode: 0,
    });
    archive.readGuestFile.mockRejectedValue(
      new GuestFileReadLimitError(maximumBytes),
    );
    await expect(
      service.downloadRuntimeFile('app-1', path),
    ).rejects.toBeInstanceOf(PayloadTooLargeException);
    expect(archive.readGuestFile).toHaveBeenCalledWith('container-1', path, {
      maximumBytes,
    });
  });
});
