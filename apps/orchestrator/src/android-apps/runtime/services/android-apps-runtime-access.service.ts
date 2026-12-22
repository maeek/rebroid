import { Inject, Injectable } from '@nestjs/common';
import type { MultipartUploadRequest } from '../../../common/http-upload';
import { AndroidAppsRuntimeDeviceService } from './android-apps-runtime-device.service';
import { AndroidAppsRuntimeDiagnosticsService } from './android-apps-runtime-diagnostics.service';
import { RuntimeDataFilesService } from './runtime-data-files.service';
import type { RuntimeFileScope } from '../utils/runtime-file-path';
import {
  INSTANCE_ADMISSION,
  type InstanceAdmissionPort,
} from '../../../instance-admission/contracts/instance-admission.port';

@Injectable()
export class AndroidAppsRuntimeAccessService {
  constructor(
    private readonly dataFiles: RuntimeDataFilesService,
    private readonly device: AndroidAppsRuntimeDeviceService,
    private readonly diagnostics: AndroidAppsRuntimeDiagnosticsService,
    @Inject(INSTANCE_ADMISSION)
    private readonly admission: InstanceAdmissionPort,
  ) {}

  containerLogs(id: string, tail = 300) {
    return this.diagnostics.containerLogs(id, tail);
  }

  eventLogs(id: string, tail = 300) {
    return this.diagnostics.eventLogs(id, tail);
  }

  adbLogs(id: string, tail = 300) {
    return this.diagnostics.adbLogs(id, tail);
  }

  listFiles(id: string, requestedPath?: string) {
    return this.dataFiles.listFiles(id, requestedPath);
  }

  uploadFile(
    id: string,
    request: MultipartUploadRequest,
    requestedPath?: string,
    overwrite = false,
    scope?: RuntimeFileScope,
  ) {
    return this.admission.admit('upload', () =>
      this.dataFiles.uploadFile(id, request, requestedPath, overwrite, scope),
    );
  }

  createDirectory(
    id: string,
    parentPath: string,
    name: string,
    scope?: RuntimeFileScope,
  ) {
    return this.dataFiles.createDirectory(id, parentPath, name, scope);
  }

  renameFile(id: string, path: string, name: string, scope?: RuntimeFileScope) {
    return this.dataFiles.renameFile(id, path, name, scope);
  }

  deleteFile(id: string, path: string, scope?: RuntimeFileScope) {
    return this.dataFiles.deleteFile(id, path, scope);
  }

  previewFile(id: string, path?: string) {
    return this.dataFiles.previewFile(id, path);
  }

  downloadRuntimeFile(id: string, requestedPath?: string) {
    return this.dataFiles.downloadRuntimeFile(id, requestedPath);
  }

  screenshot(id: string) {
    return this.device.screenshot(id);
  }
}
