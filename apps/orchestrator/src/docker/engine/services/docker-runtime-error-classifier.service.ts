import { Injectable } from '@nestjs/common';
import { DockerErrorClassifier } from '@rebroid/engine-adapter';
import type { RuntimeErrorClassifierPort } from '../../../device-runtime/contracts/runtime-error-classifier.port';

/** Classifies Docker failures for device runtime callers. */
@Injectable()
export class DockerRuntimeErrorClassifier implements RuntimeErrorClassifierPort {
  constructor(private readonly errors: DockerErrorClassifier) {}

  isNotFound(error: unknown) {
    return this.errors.isDockerNotFound(error);
  }

  isTransientTransportError(error: unknown) {
    return this.errors.isTransientDockerTransportError(error);
  }
}
