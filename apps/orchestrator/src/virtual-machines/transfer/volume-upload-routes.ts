import { HttpException, Logger } from '@nestjs/common';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { Readable } from 'node:stream';
import { z } from 'zod';
import { getErrorMessage } from '../../common/error-message';
import {
  LibvirtAdapterError,
  MAX_VOLUME_UPLOAD_BYTES,
  volumeUploadFormat,
} from '@rebroid/libvirt-adapter/contracts';
import { VIRTUAL_MACHINES_FEATURE } from '../../feature-flags/feature-flag.registry';
import { browserCredentials } from '../../browser-access/browser-credentials';
import type { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { codeOf, statusOf } from '../controllers/libvirt-error.interceptor';
import type { StoragePoolLifecycleService } from '../lifecycle/storage-pool-lifecycle.service';
import type { VolumeUploadAuthorizationService } from './volume-upload-authorization.service';

interface VolumeUploadDependencies {
  features: Pick<FeatureFlagsService, 'assertEnabled'>;
  authorization: Pick<VolumeUploadAuthorizationService, 'authorize' | 'record'>;
  pools: Pick<StoragePoolLifecycleService, 'uploadVolume'>;
}

const query = z.strictObject({
  host: z.string().min(1).max(200),
  pool: z.uuid(),
  name: z.string().min(1).max(255),
});

const logger = new Logger('VolumeUpload');

const send = (
  reply: FastifyReply,
  status: number,
  code: string,
  message: string,
) => reply.code(status).send({ statusCode: status, code, message });

/** The safe status, code and message of a failed upload. */
const failure = (error: unknown) => {
  if (error instanceof LibvirtAdapterError) {
    if (error.reason === 'insufficient_space') {
      return {
        status: 507,
        code: 'insufficient_space',
        message: error.message,
      };
    }
    if (error.reason === 'volume_exists') {
      return { status: 409, code: 'conflict', message: error.message };
    }
    return {
      status: statusOf[error.kind],
      code: codeOf[error.kind],
      message: error.message,
    };
  }
  if (error instanceof HttpException) {
    const status = error.getStatus();
    const response = error.getResponse();
    const body =
      typeof response === 'object' ? (response as Record<string, unknown>) : {};
    return {
      status,
      code: typeof body.code === 'string' ? body.code : 'failed',
      message: typeof body.message === 'string' ? body.message : error.message,
    };
  }
  logger.error(`Volume upload failed: ${getErrorMessage(error)}`);
  return {
    status: 500,
    code: 'internal',
    message: 'The orchestrator could not complete the upload.',
  };
};

/**
 * The browser's volume image upload, routed by the edge straight to the
 * orchestrator, outside the shared-secret API. Web authorizes each request
 * for its session (a platform administrator). The body is the raw image and
 * streams to the libvirt volume; nothing holds it whole.
 */
export const registerVolumeUploadRoutes = async (
  fastify: FastifyInstance,
  { features, authorization, pools }: VolumeUploadDependencies,
) => {
  await fastify.register(async (scope) => {
    scope.addContentTypeParser(
      'application/octet-stream',
      (_request, payload, done) => done(null, payload),
    );

    scope.post('/virtual-machines/transfer/volumes', async (request, reply) => {
      if (request.headers['x-rebroid-volume-upload'] !== '1') {
        return send(reply, 400, 'bad_request', 'The upload header is missing.');
      }
      const parsed = query.safeParse(request.query);
      if (!parsed.success) {
        return send(reply, 400, 'validation', 'The upload target is invalid.');
      }
      const { host, pool, name } = parsed.data;
      if (!volumeUploadFormat(name)) {
        return send(
          reply,
          400,
          'validation',
          'Use a name of letters, digits, dots, underscores and hyphens that ends in .qcow2, .raw, .img or .iso.',
        );
      }
      const credentials = browserCredentials(request.headers);
      if (!credentials) {
        return send(reply, 403, 'forbidden', 'Sign in to upload images.');
      }
      const identity = await authorization.authorize(credentials);
      if (!identity) {
        return send(reply, 403, 'forbidden', 'You cannot upload images.');
      }
      if (
        !request.headers['content-type']?.startsWith('application/octet-stream')
      ) {
        return send(
          reply,
          415,
          'bad_request',
          'Send the image as application/octet-stream.',
        );
      }
      const sizeBytes = Number(request.headers['content-length']);
      if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 1) {
        return send(reply, 411, 'bad_request', 'The image size is required.');
      }
      if (sizeBytes > MAX_VOLUME_UPLOAD_BYTES) {
        return send(
          reply,
          413,
          'payload_too_large',
          'The image is larger than an upload allows.',
        );
      }
      const aborted = new AbortController();
      request.raw.once('close', () => {
        if (!request.raw.readableEnded) {
          aborted.abort(new Error('The upload was interrupted.'));
        }
      });
      const report = {
        hostId: host,
        poolUuid: pool,
        name,
        sizeBytes,
      };
      try {
        features.assertEnabled(VIRTUAL_MACHINES_FEATURE);
        await pools.uploadVolume(
          { userId: identity.userId, scope: 'all' },
          { hostId: host, uuid: pool.toLowerCase() },
          { name, sizeBytes },
          request.body as Readable,
          aborted.signal,
        );
      } catch (error) {
        void authorization.record(identity, { ...report, outcome: 'failure' });
        const { status, code, message } = failure(error);
        return send(reply, status, code, message);
      }
      await authorization.record(identity, { ...report, outcome: 'success' });
      return reply.code(201).send({ name, sizeBytes });
    });
  });
};
