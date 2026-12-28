import { shellQuote } from '../../../common/shell-quote';
import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { posix } from 'node:path';
import { Readable } from 'node:stream';
import type { RuntimeFileUpload } from '@rebroid/core/contracts/android-runtime';
import { type MultipartUploadRequest } from '../../../common/http-upload';
import {
  INSTANCE_ADMISSION,
  type InstanceAdmissionPort,
} from '../../../instance-admission/contracts/instance-admission.port';
import {
  DEVICE_GUEST_FILES,
  type DeviceGuestFilesPort,
} from '../../../device-runtime/contracts/device-guest-files.port';
import {
  DEVICE_GUEST_SHELL,
  type DeviceGuestShellPort,
  GuestCommandFailedException,
} from '../../../device-runtime/contracts/device-guest-shell.port';
import { AndroidApplicationStatus } from '../../contracts/android-application-status';
import type { AndroidApplication } from '../../android-application.entity';
import type { RunningAndroidApplication } from '../../common/utils/running-application';
import { AndroidAppsQueryService } from '../../common/services/android-apps-query.service';
import { AndroidAppsRuntimeStateReconciler } from '../../common/services/android-apps-runtime-state-reconciler.service';
import {
  assertRuntimeFileWritable,
  normalizeDataPath,
  normalizeEntryName,
  normalizeEntryPath,
  runtimeFileWriteRoot,
  type RuntimeFileScope,
} from '../utils/runtime-file-path';
import { RedroidRuntimeConfigService } from '../../../config/redroid-runtime-config.service';
import { RuntimeFilePreviewService } from './runtime-file-preview.service';
import { RuntimeUploadStreamService } from './runtime-upload-stream.service';
import { readRuntimeDownload } from '../utils/runtime-download-limit';
import {
  runtimeFileEntry,
  uploadedRuntimeFile,
} from '../utils/android-apps-runtime-file.utils';

const resolveDataPath = (
  variable: 'dir' | 'parent' | 'source',
  root = '/data',
) => [
  '[ -L "$candidate" ] && exit 41',
  `${variable}=$(realpath "$candidate" 2>/dev/null) || exit 40`,
  `case "$${variable}" in ${shellQuote(root)}|${shellQuote(root)}/*) ;; *) exit 41 ;; esac`,
];
const resolveParentDirectory = (root: string) => [
  ...resolveDataPath('parent', root),
  '[ -d "$parent" ] || exit 44',
];
const requireNewUploadTarget = [
  '[ ! -L "$target" ] || exit 43',
  '[ ! -f "$target" ] || exit 46',
  '[ ! -e "$target" ] || exit 43',
];
const requireReplaceableTarget =
  '[ ! -L "$target" ] && { [ ! -e "$target" ] || [ -f "$target" ]; } || exit 43';

/** `stat`'s mode in hexadecimal, size, modification time and path, of which only the name counts. */
const statLine = /^([\da-f]+)\|(\d+)\|(-?\d+)\|.*\/([^/]+)$/;
const fileTypeMask = 0xf000;
/** What the listing shows. Links, sockets and devices are left out. */
const fileTypes = new Map([
  [0x4000, 'directory' as const],
  [0x8000, 'file' as const],
]);

type UploadStaging = { directory: string; stagingName: string; root: string };

const previewRuntimeKey = (app: AndroidApplication) =>
  JSON.stringify([
    app.ownerUserId,
    app.containerId,
    app.lastStartedAt,
    app.profileMode,
    app.profileName,
  ]);

@Injectable()
export class RuntimeDataFilesService {
  constructor(
    @Inject(DEVICE_GUEST_FILES)
    private readonly guestFiles: DeviceGuestFilesPort,
    @Inject(DEVICE_GUEST_SHELL)
    private readonly guest: DeviceGuestShellPort,
    private readonly reconciler: AndroidAppsRuntimeStateReconciler,
    private readonly uploads: RuntimeUploadStreamService,
    private readonly previews: RuntimeFilePreviewService,
    private readonly queries: AndroidAppsQueryService,
    private readonly redroid: RedroidRuntimeConfigService,
    @Inject(INSTANCE_ADMISSION)
    private readonly admission: InstanceAdmissionPort,
  ) {}

  private writeRoot(scope: RuntimeFileScope) {
    return runtimeFileWriteRoot(scope, this.redroid.privileged);
  }

  async listFiles(id: string, requestedPath?: string) {
    const app = await this.reconciler.requireRunningById(id);
    const directory = normalizeDataPath(requestedPath);
    const stdout = await this.runDataCommand(app, [
      `candidate=${shellQuote(directory)}`,
      ...resolveDataPath('dir'),
      '[ -d "$dir" ] || exit 44',
      // One stat reads many entries: a process for each makes a large folder take seconds.
      // An entry that is deleted meanwhile fails stat, but not the listing.
      `find "$dir" -mindepth 1 -maxdepth 1 -exec stat -c '%f|%s|%Y|%n' {} + 2>/dev/null || true`,
    ]);

    return stdout
      .split('\n')
      .flatMap((line) => {
        const [, mode, size, modified, name] = statLine.exec(line) ?? [];
        const type = name && fileTypes.get(parseInt(mode, 16) & fileTypeMask);
        if (!type) return [];
        return [
          runtimeFileEntry(
            name,
            posix.join(directory, name),
            type,
            Number(size),
            Number(modified),
          ),
        ];
      })
      .sort((left, right) => {
        if (left.type !== right.type) {
          return left.type === 'directory' ? -1 : 1;
        }
        return left.name.localeCompare(right.name);
      });
  }

  uploadFile(
    id: string,
    request: MultipartUploadRequest,
    requestedPath?: string,
    overwrite = false,
    scope: RuntimeFileScope = 'all',
  ) {
    return this.admission.admit('upload', async () => {
      const root = this.writeRoot(scope);
      return this.uploads.consumeFileUpload(id, request, async () => {
        const app = await this.reconciler.requireRunningById(id);
        const directory = normalizeDataPath(requestedPath);
        assertRuntimeFileWritable(directory, root, true);
        return (stream, name) =>
          this.storeRunningFileStream(app, stream, name, directory, {
            overwrite,
            root,
          });
      });
    });
  }

  async createDirectory(
    id: string,
    requestedParentPath: string,
    value: string,
    scope: RuntimeFileScope = 'all',
  ) {
    const root = this.writeRoot(scope);
    const parentPath = normalizeDataPath(requestedParentPath);
    assertRuntimeFileWritable(parentPath, root, true);
    const app = await this.reconciler.requireRunningById(id);
    const name = normalizeEntryName(value);
    const path = posix.join(parentPath, name);
    await this.runDataCommand(app, [
      `candidate=${shellQuote(parentPath)}`,
      `name=${shellQuote(name)}`,
      ...resolveParentDirectory(root),
      'target="$parent/$name"',
      '[ ! -e "$target" ] && [ ! -L "$target" ] || exit 43',
      'mkdir "$target"',
    ]);
    return runtimeFileEntry(name, path, 'directory', null);
  }

  async renameFile(
    id: string,
    requestedPath: string,
    value: string,
    scope: RuntimeFileScope = 'all',
  ) {
    const root = this.writeRoot(scope);
    const path = normalizeEntryPath(requestedPath);
    assertRuntimeFileWritable(path, root, false);
    const app = await this.reconciler.requireRunningById(id);
    const name = normalizeEntryName(value);
    const destinationPath = posix.join(posix.dirname(path), name);
    const stdout = await this.runDataCommand(app, [
      `candidate=${shellQuote(path)}`,
      `name=${shellQuote(name)}`,
      ...resolveDataPath('source', root),
      `[ "$source" != ${shellQuote(root)} ] || exit 41`,
      'parent=${source%/*}',
      'target="$parent/$name"',
      '[ ! -e "$target" ] && [ ! -L "$target" ] || exit 43',
      'if [ -d "$source" ]; then type=directory; else [ -f "$source" ] || exit 44; type=file; fi',
      'mv "$source" "$target"',
      'modified=$(stat -c %Y "$target" 2>/dev/null || echo 0)',
      'if [ "$type" = file ]; then size=$(stat -c %s "$target" 2>/dev/null || echo 0); else size=0; fi',
      'printf "%s\\t%s\\t%s" "$type" "$modified" "$size"',
    ]).finally(() => this.previews.invalidate(app.containerId));
    const [type = 'file', modified = '0', size = '0'] = stdout.split('\t');
    return runtimeFileEntry(
      name,
      destinationPath,
      type === 'directory' ? 'directory' : 'file',
      Number(size) || 0,
      Number(modified) || 0,
    );
  }

  async deleteFile(
    id: string,
    requestedPath: string,
    scope: RuntimeFileScope = 'all',
  ) {
    const root = this.writeRoot(scope);
    const path = normalizeEntryPath(requestedPath);
    assertRuntimeFileWritable(path, root, false);
    const app = await this.reconciler.requireRunningById(id);
    const stdout = await this.runDataCommand(app, [
      `candidate=${shellQuote(path)}`,
      ...resolveDataPath('source', root),
      `[ "$source" != ${shellQuote(root)} ] || exit 41`,
      'if [ -d "$source" ]; then type=directory; else [ -f "$source" ] || exit 44; type=file; fi',
      'rm -rf "$source"',
      'printf "%s" "$type"',
    ]).finally(() => this.previews.invalidate(app.containerId));
    return {
      deleted: true,
      path,
      type:
        stdout.trim() === 'directory'
          ? ('directory' as const)
          : ('file' as const),
    };
  }

  async previewFile(id: string, requestedPath?: string) {
    const app = await this.reconciler.requireRunningById(id);
    const path = normalizeEntryPath(requestedPath);
    const runtime = previewRuntimeKey(app);
    const resolveFile = () => this.resolvePreviewFile(app, path);
    const file = await resolveFile();
    const content = await this.previews.read(
      app.containerId,
      runtime,
      file,
      resolveFile,
    );
    const current = await this.queries.getStored(id);
    if (
      current.status !== AndroidApplicationStatus.Running ||
      previewRuntimeKey(current) !== runtime
    ) {
      throw new ConflictException(
        'Android runtime changed while preparing its preview.',
      );
    }
    return { content, mimeType: 'image/webp' };
  }

  private async resolvePreviewFile(
    app: RunningAndroidApplication,
    path: string,
  ) {
    const resolvedFile = await this.runDataCommand(app, [
      `candidate=${shellQuote(path)}`,
      ...resolveDataPath('source'),
      '[ -f "$source" ] || exit 44',
      'version=$(stat -c "%d|%i|%s|%y|%z" "$source" 2>/dev/null || true)',
      'printf "%s\t%s" "$source" "$version"',
    ]);
    const separator = resolvedFile.lastIndexOf('\t');
    if (separator < 0)
      throw new ConflictException('Runtime image metadata could not be read.');
    const version = resolvedFile.slice(separator + 1);
    const fields = version.split('|');
    // A coarse or unsupported change timestamp cannot distinguish same-second rewrites.
    const precise =
      fields.length === 5 &&
      fields.slice(0, 3).every((field) => /^\d+$/.test(field)) &&
      /\d{2}:\d{2}:\d{2}\.\d+/.test(fields[3]) &&
      /\d{2}:\d{2}:\d{2}\.\d*[1-9]/.test(fields[4]);
    return {
      path: resolvedFile.slice(0, separator),
      version: precise ? version : null,
    };
  }

  async downloadRuntimeFile(id: string, requestedPath?: string) {
    const app = await this.reconciler.requireRunningById(id);
    const filePath = normalizeEntryPath(requestedPath);
    const resolvedPath = (
      await this.runDataCommand(app, [
        `candidate=${shellQuote(filePath)}`,
        ...resolveDataPath('source'),
        '[ -f "$source" ] || exit 44',
        'printf "%s" "$source"',
      ])
    ).trim();
    const content = await readRuntimeDownload(
      this.guestFiles,
      app.containerId,
      resolvedPath,
    );

    return {
      name: posix.basename(filePath),
      mimeType: 'application/octet-stream',
      dataUrl: `data:application/octet-stream;base64,${content.toString('base64')}`,
    };
  }

  private async storeRunningFileStream(
    app: RunningAndroidApplication,
    stream: Readable,
    originalName: string,
    directory: string,
    { overwrite, root }: { overwrite: boolean; root: string },
  ): Promise<RuntimeFileUpload> {
    const fileName = normalizeEntryName(originalName);
    const resolvedDirectory = (
      await this.runDataCommand(app, [
        `candidate=${shellQuote(directory)}`,
        `name=${shellQuote(fileName)}`,
        ...resolveParentDirectory(root),
        'target="$parent/$name"',
        ...(overwrite ? [requireReplaceableTarget] : requireNewUploadTarget),
        'printf "%s" "$parent"',
      ])
    ).trim();
    const sizeBytes = await this.uploads.withStagedFile(
      stream,
      async (tempPath) => {
        const stagingName = `.rebroid-upload-${randomUUID()}`;
        const staging = { directory: resolvedDirectory, stagingName, root };
        const stagingDirectory = await this.createUploadStagingDirectory(
          app,
          staging,
        );
        try {
          await this.guestFiles.copyFileIntoGuest(
            app.containerId,
            tempPath,
            stagingDirectory,
            fileName,
          );
          await this.finalizeStagedUpload(
            app,
            staging,
            fileName,
            overwrite,
          ).finally(() => this.previews.invalidate(app.containerId));
        } finally {
          await this.removeUploadStagingDirectory(app, staging);
        }
      },
    );

    return uploadedRuntimeFile(directory, fileName, sizeBytes);
  }

  private async createUploadStagingDirectory(
    app: RunningAndroidApplication,
    staging: UploadStaging,
  ) {
    await this.runDataCommand(app, [
      ...this.uploadStagingPreamble(staging),
      '[ ! -e "$staging_dir" ] && [ ! -L "$staging_dir" ] || exit 43',
      'mkdir -m 700 "$staging_dir" || exit 45',
    ]);
    return posix.join(staging.directory, staging.stagingName);
  }

  private async finalizeStagedUpload(
    app: RunningAndroidApplication,
    staging: UploadStaging,
    fileName: string,
    overwrite: boolean,
  ) {
    await this.runDataCommand(app, [
      ...this.uploadStagingPreamble(staging),
      `name=${shellQuote(fileName)}`,
      '[ -d "$staging_dir" ] && [ ! -L "$staging_dir" ] || exit 44',
      'staged="$staging_dir/$name"',
      '[ -f "$staged" ] && [ ! -L "$staged" ] || exit 44',
      'target="$parent/$name"',
      'trap \'rm -rf "$staging_dir"\' EXIT',
      ...(overwrite
        ? [requireReplaceableTarget, 'mv -f "$staged" "$parent" || exit 45']
        : [
            'if ! ln "$staged" "$parent" 2>/dev/null; then',
            ...requireNewUploadTarget,
            '  exit 45',
            'fi',
          ]),
      'rm -rf "$staging_dir" || exit 45',
      'trap - EXIT',
    ]);
  }

  private async removeUploadStagingDirectory(
    app: RunningAndroidApplication,
    staging: UploadStaging,
  ) {
    await this.runDataCommand(app, [
      ...this.uploadStagingPreamble(staging),
      'rm -rf "$staging_dir"',
    ]).catch(() => undefined);
  }

  private uploadStagingPreamble({
    directory,
    stagingName,
    root,
  }: UploadStaging) {
    return [
      `candidate=${shellQuote(directory)}`,
      `staging_name=${shellQuote(stagingName)}`,
      ...resolveParentDirectory(root),
      'staging_dir="$parent/$staging_name"',
    ];
  }

  private async runDataCommand(
    app: RunningAndroidApplication,
    lines: string[],
  ) {
    try {
      const { stdout } = await this.guest.runWithOutput(app.containerId, [
        'sh',
        '-lc',
        lines.join('\n'),
      ]);
      return stdout;
    } catch (error) {
      if (!(error instanceof GuestCommandFailedException)) {
        throw error;
      }
      if (error.details.exitCode === 40) {
        throw new NotFoundException('Runtime file or directory was not found.');
      }
      if (error.details.exitCode === 41) {
        throw new ConflictException(
          'Runtime paths must resolve inside /data and cannot be symbolic links.',
        );
      }
      if (error.details.exitCode === 43) {
        throw new ConflictException(
          'A file or directory with that name already exists.',
        );
      }
      if (error.details.exitCode === 46) {
        throw new ConflictException({
          code: 'runtime_file_exists',
          message: 'A file with that name already exists.',
          statusCode: 409,
        });
      }
      if (error.details.exitCode === 44) {
        throw new ConflictException(
          'Runtime file or directory type is invalid.',
        );
      }
      throw error;
    }
  }
}
