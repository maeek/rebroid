import { Injectable } from '@nestjs/common';
import { stat } from 'node:fs/promises';
import { isMissingFileError } from '../../../common/errno';
import { OperationDeadline } from '../../../common/operation-deadline';
import {
  isSupportedStatus,
  type FeatureSupport,
} from '../../../feature-flags/contracts/feature-support-probe';
import { SettingsSubscribers } from '../../../settings/settings-subscribers';
import type { LocalEnginePort } from '../../contracts/local-engine.port';
import { DockerEngineService } from './docker-engine.service';

/** How long the engine may take to answer a support check. */
const PING_DEADLINE_MS = 3_000;

/** The server has an engine when the configured socket exists and is a socket. */
@Injectable()
export class LocalEngineService implements LocalEnginePort {
  private installed = true;
  private looking?: Promise<FeatureSupport>;
  private readonly subscribers = new SettingsSubscribers(
    LocalEngineService.name,
  );

  constructor(private readonly engine: DockerEngineService) {}

  isInstalled() {
    return this.installed;
  }

  subscribe(listener: () => void) {
    return this.subscribers.subscribe(listener);
  }

  support(): Promise<FeatureSupport> {
    this.looking ??= this.look().finally(() => {
      this.looking = undefined;
    });
    return this.looking;
  }

  async requirement(): Promise<FeatureSupport> {
    const { status, message } = await this.support();
    return status === 'available'
      ? { status, message: '' }
      : {
          status,
          message: `Needs a container engine on this server. ${message}`,
        };
  }

  private async look() {
    const support = await this.read();
    const installed = isSupportedStatus(support.status);
    if (installed !== this.installed) {
      this.installed = installed;
      this.subscribers.notify();
    }
    return support;
  }

  private async read(): Promise<FeatureSupport> {
    const socketPath = this.engine.localSocketPath;
    if (socketPath) {
      try {
        if (!(await stat(socketPath)).isSocket())
          return {
            status: 'missing',
            message: `${socketPath} is not a socket. Mount the Docker socket there.`,
          };
      } catch (error) {
        return {
          status: 'missing',
          message: isMissingFileError(error)
            ? `Docker socket not found at ${socketPath}. Mount the Docker socket there.`
            : `Docker socket at ${socketPath} cannot be read.`,
        };
      }
    }
    try {
      await this.engine.ping({
        deadline: new OperationDeadline(PING_DEADLINE_MS),
      });
      return { status: 'available', message: 'Docker engine answers.' };
    } catch {
      return {
        status: 'unreachable',
        message: socketPath
          ? 'Docker socket found, but the engine is not responding.'
          : 'Docker engine is not responding.',
      };
    }
  }
}
