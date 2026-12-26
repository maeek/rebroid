import { machineFileLimits } from '@rebroid/core/contracts/machine-file-values';
import type {
  MachineUpload,
  MachineUploadQuery,
} from '@rebroid/core/contracts/machine-files';
import { BadRequestException } from '@nestjs/common';
import { errorBody } from '../../common/errors/error-body';
import {
  consumeSingleFileUpload,
  type MultipartUploadRequest,
} from '../../common/http-upload';
import { fileTooLarge } from './ssh-file-errors';
import type { SshFiles } from './ssh-files';

const incomplete = () =>
  new BadRequestException(errorBody('validation', 'The file is incomplete.'));

/** Writes the file of a multipart request to the computer. One that is cut off or too large leaves nothing there. */
export const receiveSshFile = (
  files: SshFiles,
  { path, name }: MachineUploadQuery,
  request: MultipartUploadRequest,
): Promise<MachineUpload> =>
  consumeSingleFileUpload({
    request,
    fieldName: 'file',
    maxBytes: machineFileLimits.upload,
    missingError: incomplete,
    canceledError: incomplete,
    limitError: fileTooLarge,
    consume: (stream) =>
      files.store(path, name, stream as AsyncIterable<Buffer>),
  });
