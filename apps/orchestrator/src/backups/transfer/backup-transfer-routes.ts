import { HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { createReadStream } from 'node:fs';
import type { Readable } from 'node:stream';
import { z } from 'zod';
import { getErrorMessage } from '../../common/error-message';
import {
  statusErrorCode,
  type OrchestratorErrorCode,
} from '../../common/errors/error-codes';
import type { InstanceAdmissionPort } from '../../instance-admission/contracts/instance-admission.port';
import type { BackupSetupEligibilityPort } from '../contracts/backup-setup-eligibility.port';
import { isBackupFileName } from '../files/backup-file-names';
import type { BackupFilesService } from '../files/backup-files.service';
import {
  backupTransferCredentials,
  type BackupTransferAuthorizationService,
} from './backup-transfer-authorization.service';
import { parseByteRange } from './http-range';

interface BackupTransferDependencies {
  authorization: Pick<
    BackupTransferAuthorizationService,
    'authorize' | 'recordUpload'
  >;
  files: Pick<BackupFilesService, 'resolve' | 'receiveUpload' | 'freeBytes'>;
  admission: Pick<InstanceAdmissionPort, 'admit'>;
  setupEligibility: BackupSetupEligibilityPort;
}

const uploadQuery = z.strictObject({ purpose: z.enum(['console', 'setup']) });
const logger = new Logger('BackupTransfer');

const sendError = (
  reply: FastifyReply,
  status: number,
  code: OrchestratorErrorCode,
  message: string,
) => reply.code(status).send({ statusCode: status, code, message });

const sendException = (reply: FastifyReply, error: unknown) => {
  if (error instanceof HttpException) {
    const status = error.getStatus();
    const response = error.getResponse();
    const body =
      typeof response === 'object' ? (response as Record<string, unknown>) : {};
    return reply.code(status).send({
      statusCode: status,
      code: typeof body.code === 'string' ? body.code : statusErrorCode(status),
      message: typeof body.message === 'string' ? body.message : error.message,
    });
  }
  logger.error(`Backup transfer failed: ${getErrorMessage(error)}`);
  return sendError(
    reply,
    HttpStatus.INTERNAL_SERVER_ERROR,
    'internal',
    'The orchestrator could not complete the transfer.',
  );
};

/**
 * Whether a download request starts the download: no Range, or one from the
 * first byte. Resumed requests are authorized too, but not audited again.
 */
const startsDownload = (range: string | undefined) =>
  !range || /^bytes=0-/.test(range.trim());

/** Decodes the optional original file name header, which web URI-encodes. */
const originalName = (value: string | string[] | undefined) => {
  const raw = Array.isArray(value) ? value[0] : value;
  if (!raw) return undefined;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
};

/**
 * Browser transfers routed by the edge straight to the orchestrator, outside
 * the shared-secret API: a download with Range support and an upload into the
 * backups directory. Each request is authorized by web for its session.
 */
export const registerBackupTransferRoutes = async (
  fastify: FastifyInstance,
  {
    authorization,
    files,
    admission,
    setupEligibility,
  }: BackupTransferDependencies,
) => {
  await fastify.register(async (scope) => {
    // The upload body streams to disk; nothing buffers or limits it here.
    scope.addContentTypeParser(
      'application/octet-stream',
      (_request, payload, done) => done(null, payload),
    );

    scope.get<{ Params: { fileName: string } }>(
      '/backups/transfer/files/:fileName',
      async (request, reply) => {
        const { fileName } = request.params;
        if (!isBackupFileName(fileName))
          return sendError(reply, 404, 'not_found', 'Backup file not found.');
        const credentials = backupTransferCredentials(request.headers, {
          requireOrigin: false,
        });
        if (!credentials)
          return sendError(
            reply,
            403,
            'forbidden',
            'Sign in to download backups.',
          );
        if (
          !(await authorization.authorize(credentials, 'download', {
            fileName,
            first: startsDownload(request.headers.range),
          }))
        )
          return sendError(
            reply,
            403,
            'forbidden',
            'You cannot download backups.',
          );
        try {
          return await sendFile(
            request,
            reply,
            fileName,
            await files.resolve(fileName),
          );
        } catch (error) {
          return sendException(reply, error);
        }
      },
    );

    scope.post('/backups/transfer/upload', async (request, reply) => {
      if (request.headers['x-rebroid-backup-upload'] !== '1')
        return sendError(
          reply,
          400,
          'bad_request',
          'The upload header is missing.',
        );
      const query = uploadQuery.safeParse(request.query);
      if (!query.success)
        return sendError(
          reply,
          400,
          'validation',
          'The upload purpose is invalid.',
        );
      const credentials = backupTransferCredentials(request.headers, {
        requireOrigin: true,
      });
      if (!credentials)
        return sendError(reply, 403, 'forbidden', 'Sign in to upload backups.');
      const setup = query.data.purpose === 'setup';
      const identity = await authorization.authorize(
        credentials,
        setup ? 'setup-upload' : 'upload',
      );
      if (!identity)
        return sendError(reply, 403, 'forbidden', 'You cannot upload backups.');
      if (setup && !(await setupEligibility.check()).empty)
        return sendError(
          reply,
          409,
          'backup_setup_ineligible',
          'This instance already has state, so a backup cannot be restored from setup.',
        );
      if (
        !request.headers['content-type']?.startsWith('application/octet-stream')
      )
        return sendError(
          reply,
          415,
          'bad_request',
          'Send the backup as application/octet-stream.',
        );
      const length = Number(request.headers['content-length']);
      const free = await files.freeBytes();
      if (free !== null && Number.isFinite(length) && length > free)
        return sendError(
          reply,
          HttpStatus.INSUFFICIENT_STORAGE,
          'insufficient_space',
          'The backup does not fit in the backups directory.',
        );
      const aborted = new AbortController();
      request.raw.once('close', () => {
        if (!request.raw.readableEnded)
          aborted.abort(new Error('The upload was interrupted.'));
      });
      try {
        const stored = await admission.admit('upload', () =>
          files.receiveUpload(
            request.body as Readable,
            originalName(request.headers['x-rebroid-backup-name']),
            aborted.signal,
          ),
        );
        await authorization.recordUpload(identity, {
          fileName: stored.fileName,
          purpose: query.data.purpose,
        });
        return await reply.code(201).send(stored);
      } catch (error) {
        return sendException(reply, error);
      }
    });
  });
};

async function sendFile(
  request: FastifyRequest,
  reply: FastifyReply,
  fileName: string,
  file: { path: string; sizeBytes: number; modifiedAt: Date },
) {
  const size = file.sizeBytes;
  const etag = `"${size.toString(16)}-${file.modifiedAt.getTime().toString(16)}"`;
  const lastModified = file.modifiedAt.toUTCString();
  reply.headers({
    'accept-ranges': 'bytes',
    'content-type': 'application/zip',
    'content-disposition': `attachment; filename="${fileName}"`,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    etag,
    'last-modified': lastModified,
  });
  const ifRange = request.headers['if-range'];
  const rangeHeader =
    !ifRange || ifRange === etag || ifRange === lastModified
      ? request.headers.range
      : undefined;
  const range = parseByteRange(rangeHeader, size);
  if (range.kind === 'unsatisfiable')
    return reply.code(416).header('content-range', `bytes */${size}`).send();
  const [start, end] =
    range.kind === 'partial' ? [range.start, range.end] : [0, size - 1];
  if (range.kind === 'partial')
    reply.code(206).header('content-range', `bytes ${start}-${end}/${size}`);
  reply.header('content-length', String(Math.max(0, end - start + 1)));
  if (request.method === 'HEAD' || size === 0) return reply.send();
  return reply.send(createReadStream(file.path, { start, end }));
}
