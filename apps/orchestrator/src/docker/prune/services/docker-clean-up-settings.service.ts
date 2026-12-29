import {
  Inject,
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type { DockerCleanUpSettings } from '@rebroid/core/contracts/docker-clean-up';
import { defaultDockerCleanUpSettings } from '@rebroid/core/contracts/docker-values';
import {
  DOCKER_CLEAN_UP_SETTINGS_STORAGE,
  type DockerCleanUpSettingsStorage,
} from '../../../settings/contracts/settings-ports';
import type { DockerCleanUpSettingsPort } from '../../contracts/docker-clean-up-settings.port';

@Injectable()
export class DockerCleanUpSettingsService
  implements DockerCleanUpSettingsPort, OnModuleInit, OnModuleDestroy
{
  private saved: DockerCleanUpSettings | undefined;
  private unsubscribe?: () => void;

  constructor(
    @Inject(DOCKER_CLEAN_UP_SETTINGS_STORAGE)
    private readonly storage: DockerCleanUpSettingsStorage,
  ) {}

  async onModuleInit() {
    this.unsubscribe = await this.storage.subscribeDockerCleanUpSettings(
      (saved) => {
        this.saved = saved;
      },
    );
  }

  onModuleDestroy() {
    this.unsubscribe?.();
  }

  current() {
    return this.saved ?? defaultDockerCleanUpSettings;
  }

  async update(settings: DockerCleanUpSettings) {
    await this.storage.updateDockerCleanUpSettings(settings);
    return this.current();
  }
}
