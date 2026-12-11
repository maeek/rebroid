import { Injectable } from '@nestjs/common';
import type { RuntimeErrorClassifierPort } from '../../../device-runtime/contracts/runtime-error-classifier.port';
import { DockerErrorClassifier } from './docker-error-classifier.service';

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
