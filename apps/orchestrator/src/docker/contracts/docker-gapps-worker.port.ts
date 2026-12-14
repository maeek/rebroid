import type { Readable } from 'node:stream';

export const DOCKER_GAPPS_WORKER = Symbol('DOCKER_GAPPS_WORKER');

export type GappsWorkerRecipe =
  'mindthegapps' | 'mindthegapps-gsf' | 'android-generic';

export interface DockerGappsWorkerRequest {
  recipe: GappsWorkerRecipe;
  image: string;
  jobId: string;
  androidVersion: string;
  sourceRepository: string;
  sourceRevision: string;
  signal: AbortSignal;
  onLog: (message: string) => void;
  consumeArchive: (source: Readable, signal: AbortSignal) => Promise<void>;
}

export interface DockerGappsWorkerPort {
  run(request: DockerGappsWorkerRequest): Promise<void>;
  hasUnstoppedWorkers(): Promise<boolean>;
}
