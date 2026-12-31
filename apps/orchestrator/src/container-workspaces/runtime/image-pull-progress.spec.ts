import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { WorkspacePull } from '@rebroid/core/contracts/container-workspaces';
import { pullProgress } from './image-pull-progress';

describe('the progress of a pull', () => {
  let told: WorkspacePull[];

  beforeEach(() => {
    vi.useFakeTimers();
    told = [];
  });

  it('counts each layer once, and tells at most once a second', () => {
    const progress = pullProgress((pull) => told.push(pull));
    progress.phase('contacting-registry');
    progress.message('Pulling from linuxserver/chromium sha256:0f5eaa917f8f');
    progress.message('Pulling fs layer aaaaaaaaaaaa');
    progress.message('Already exists bbbbbbbbbbbb');
    progress.message(
      'Downloading [=====>          ]  12.3MB/90.1MB aaaaaaaaaaaa',
    );
    progress.phase('transferring-layers');
    expect(told).toEqual([
      { phase: 'contacting-registry', layersDone: 0, layersTotal: 0 },
    ]);

    vi.advanceTimersByTime(1_000);
    progress.message('Pull complete aaaaaaaaaaaa');
    progress.message('Pull complete aaaaaaaaaaaa');
    vi.advanceTimersByTime(5_000);
    expect(told.slice(1)).toEqual([
      { phase: 'transferring-layers', layersDone: 1, layersTotal: 2 },
      { phase: 'transferring-layers', layersDone: 2, layersTotal: 2 },
    ]);
    progress.end();
  });

  it('is silent after its end, though the engine goes on', () => {
    const progress = pullProgress((pull) => told.push(pull));
    progress.phase('contacting-registry');
    progress.message('Pulling fs layer aaaaaaaaaaaa');
    progress.end();
    progress.message('Pull complete aaaaaaaaaaaa');
    vi.advanceTimersByTime(5_000);
    expect(told).toHaveLength(1);
  });
});
