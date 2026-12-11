import {
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  RUNTIME_ERROR_CLASSIFIER,
  type RuntimeErrorClassifierPort,
} from '../../../device-runtime/contracts/runtime-error-classifier.port';
import {
  DOCKER_IMAGE_RUNTIME_METADATA,
  type DockerImageRuntimeMetadataPort,
} from '../../../docker/contracts/docker-image-runtime-metadata.port';
import {
  DOCKER_IMAGE_RUNTIME,
  type DockerImageRuntimePort,
} from '../../../docker/contracts/docker-image-runtime.port';
import {
  resolveRuntimeImageMetadata,
  imageIncludesGooglePlayServices,
  type RuntimeImageKind,
} from '@rebroid/core/android/redroid-runtime';

const connectionErrorCodes = new Set([
  'EACCES',
  'ECONNREFUSED',
  'EHOSTUNREACH',
  'ENOENT',
  'ENETUNREACH',
  'ENOTFOUND',
  'EPERM',
]);

@Injectable()
export class AndroidRuntimeImageResolverService {
  constructor(
    @Inject(RUNTIME_ERROR_CLASSIFIER)
    private readonly runtimeErrors: RuntimeErrorClassifierPort,
    @Inject(DOCKER_IMAGE_RUNTIME)
    private readonly images: DockerImageRuntimePort,
    @Inject(DOCKER_IMAGE_RUNTIME_METADATA)
    private readonly metadata: DockerImageRuntimeMetadataPort,
  ) {}

  async includesGooglePlay(image: string): Promise<boolean | null> {
    const inspect = await this.inspectImage(image);
    if (!inspect) return null;
    const labels = inspect.Config?.Labels;
    const resolved = await this.metadata.resolveForReference(image, {
      imageId: inspect.Id,
      labels,
    });
    return imageIncludesGooglePlayServices(resolved, labels);
  }

  async resolveKind(image: string): Promise<RuntimeImageKind> {
    const inspect = await this.inspectImage(image);
    if (!inspect)
      return resolveRuntimeImageMetadata({ image }).metadata.runtimeKind;

    const resolved = await this.metadata.resolveForReference(image, {
      imageId: inspect.Id,
      labels: inspect.Config?.Labels ?? null,
    });
    return resolved.metadata.runtimeKind;
  }

  private async inspectImage(image: string) {
    try {
      return await this.images.inspectImage(image);
    } catch (error) {
      if (this.runtimeErrors.isNotFound(error)) return null;
      if (
        (error instanceof Error &&
          'code' in error &&
          typeof error.code === 'string' &&
          connectionErrorCodes.has(error.code)) ||
        this.runtimeErrors.isTransientTransportError(error)
      ) {
        throw new ServiceUnavailableException(
          {
            statusCode: 503,
            code: 'container_engine_unavailable',
            message: 'The container engine is unavailable.',
          },
          { cause: error },
        );
      }
      throw error;
    }
  }
}
