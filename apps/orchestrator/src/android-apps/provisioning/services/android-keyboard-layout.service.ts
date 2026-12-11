import { Inject, Injectable } from '@nestjs/common';
import { Readable } from 'node:stream';
import {
  DOCKER_CONTAINER_ARCHIVE,
  type DockerContainerArchivePort,
} from '../../../docker/contracts/docker-container-archive.port';
import {
  RUNTIME_ERROR_CLASSIFIER,
  type RuntimeErrorClassifierPort,
} from '../../../device-runtime/contracts/runtime-error-classifier.port';

const layoutPath = 'usr/keychars/Virtual.kcm';
const marker = '# Rebroid virtual keyboard\n';
const polishKeys = new Map(
  Object.entries({
    A: 'ą',
    C: 'ć',
    E: 'ę',
    L: 'ł',
    N: 'ń',
    O: 'ó',
    S: 'ś',
    X: 'ź',
    Z: 'ż',
  }),
);

const kcmCharacter = (character: string) =>
  `'\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}'`;

function extendVirtualKeyboard(source: string) {
  return source.replace(
    /^key ([A-Z])\s*\{([^}]+)\}/gm,
    (block: string, key: string, body: string) => {
      const letter = polishKeys.get(key);
      if (!letter || /\bralt\b/.test(body)) return block;
      const lower = kcmCharacter(letter);
      const upper = kcmCharacter(letter.toUpperCase());
      return `key ${key} {${body.trimEnd()}\n    ralt: ${lower}\n    ralt+shift, ralt+capslock: ${upper}\n    ralt+shift+capslock: ${lower}\n}`;
    },
  );
}

@Injectable()
export class AndroidKeyboardLayoutService {
  constructor(
    @Inject(DOCKER_CONTAINER_ARCHIVE)
    private readonly archive: DockerContainerArchivePort,
    @Inject(RUNTIME_ERROR_CLASSIFIER)
    private readonly runtimeErrors: RuntimeErrorClassifierPort,
  ) {}

  async prepare(containerId: string) {
    // Android prefers the vendor map. Derive it from the image's untouched system
    // map on each start so an interrupted upload is recoverable before Android boots.
    const vendor = await this.readLayout(containerId, 'vendor');
    if (vendor && !vendor.startsWith(marker) && !marker.startsWith(vendor))
      return;
    const system = await this.readLayout(containerId, 'system');
    if (!system) return;
    const extended = extendVirtualKeyboard(system);
    if (extended === system) return;
    const contents = marker + extended;
    if (vendor === contents) return;
    const bytes = Buffer.from(contents);
    await this.archive.copyStreamToContainer(
      containerId,
      Readable.from([bytes]),
      '/vendor',
      layoutPath,
      bytes.length,
    );
  }

  private async readLayout(containerId: string, partition: string) {
    try {
      const file = await this.archive.readFileFromContainer(
        containerId,
        `/${partition}/${layoutPath}`,
        { maximumBytes: 128 * 1024 },
      );
      return file.toString('utf8');
    } catch (error) {
      if (this.runtimeErrors.isNotFound(error)) return null;
      throw error;
    }
  }
}
