import type { DockerCleanUpSettings } from '@rebroid/core/contracts/docker-clean-up';

export const DOCKER_CLEAN_UP_SETTINGS = Symbol('DOCKER_CLEAN_UP_SETTINGS');

/** What counts as unused, for every clean-up of Docker. */
export interface DockerCleanUpSettingsPort {
  current(): DockerCleanUpSettings;
  update(settings: DockerCleanUpSettings): Promise<DockerCleanUpSettings>;
}
