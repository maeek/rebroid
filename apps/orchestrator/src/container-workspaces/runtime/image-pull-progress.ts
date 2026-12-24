import type { WorkspacePull } from '@rebroid/core/contracts/container-workspaces';
import type { DockerImagePullPhase } from '../../docker/contracts/docker-image-runtime.port';

const publishEveryMs = 1_000;

/** What the engine says of one layer: its status, a progress bar while it works, and the layer's id. */
const layerPattern = /^(.+?)(?: \[.*)? ([a-f0-9]{12})$/;
const doneStatuses = new Set(['Already exists', 'Pull complete']);

/** Turns the engine's messages about a pull into counted layers, at most once a second. */
export const pullProgress = (onPull: (pull: WorkspacePull) => void) => {
  const layers = new Map<string, boolean>();
  let phase: DockerImagePullPhase = 'contacting-registry';
  let timer: NodeJS.Timeout | undefined;
  let sentAt = 0;
  let ended = false;
  const send = () => {
    timer = undefined;
    sentAt = Date.now();
    onPull({
      phase,
      layersDone: [...layers.values()].filter(Boolean).length,
      layersTotal: layers.size,
    });
  };
  const changed = () => {
    if (timer || ended) return;
    const wait = sentAt + publishEveryMs - Date.now();
    if (wait <= 0) return send();
    timer = setTimeout(send, wait);
    timer.unref();
  };
  return {
    phase: (next: DockerImagePullPhase) => {
      phase = next;
      changed();
    },
    message: (text: string) => {
      const [, status, layer] = layerPattern.exec(text) ?? [];
      if (!layer) return;
      const done = doneStatuses.has(status);
      if (layers.has(layer) && layers.get(layer) === done) return;
      layers.set(layer, done || (layers.get(layer) ?? false));
      changed();
    },
    /** An abandoned pull goes on, and nobody hears of it. */
    end: () => {
      ended = true;
      clearTimeout(timer);
    },
  };
};
