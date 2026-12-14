import {
  runtimeImageLabelKeys,
  type SupportedGappsAndroidVersion,
} from '@rebroid/core/android/redroid-runtime';
import type { DockerImageRuntimePort } from '../../docker/contracts/docker-image-runtime.port';
import {
  dockerfileWithRequiredLabels,
  requiredRuntimeImageLabels,
} from '../utils/container-image-dockerfile-labels';

export type GappsImageStartup = { entrypoint: string[]; cmd: string[] };
export const gappsRuntimeMetadata = (androidVersion: string) =>
  ({
    runtimeKind: 'redroid',
    androidVersion,
    architecture: 'amd64',
    gmsMode: 'gapps',
    signatureSpoofing: 'not_applicable',
  }) as const;

export function validateImageMetadata(
  targetImage: string,
  androidVersion: SupportedGappsAndroidVersion,
  inspect: Awaited<ReturnType<DockerImageRuntimePort['inspectImage']>>,
  startup: GappsImageStartup,
) {
  if (!inspect.RepoTags?.includes(targetImage)) {
    throw new Error(`Built image is missing expected tag ${targetImage}.`);
  }
  if (
    JSON.stringify(inspect.Config?.Entrypoint) !==
      JSON.stringify(startup.entrypoint) ||
    JSON.stringify(inspect.Config?.Cmd ?? []) !== JSON.stringify(startup.cmd)
  ) {
    throw new Error(
      `Built image ${targetImage} has an unexpected startup command.`,
    );
  }
  const labels = inspect.Config?.Labels ?? {};
  const expected = requiredRuntimeImageLabels(
    gappsRuntimeMetadata(androidVersion),
  );
  for (const [key, value] of Object.entries(expected)) {
    if (labels[key] !== value) {
      throw new Error(`Built image is missing required label ${key}.`);
    }
  }
  return {
    imageId: inspect.Id,
    tag: targetImage,
    managedLabel: labels[runtimeImageLabelKeys.managed],
  };
}

export function gappsDockerfile(
  baseImage: string,
  androidVersion: string,
  startup?: GappsImageStartup,
) {
  const instructions = [
    `FROM ${baseImage}`,
    'USER 0:0',
    'COPY system/ /system/',
  ];
  if (startup) {
    instructions.push(`ENTRYPOINT ${JSON.stringify(startup.entrypoint)}`);
    // Setting ENTRYPOINT clears any CMD inherited from the base image.
    if (startup.cmd.length > 0) {
      instructions.push(`CMD ${JSON.stringify(startup.cmd)}`);
    }
  }
  return dockerfileWithRequiredLabels(
    instructions.join('\n'),
    requiredRuntimeImageLabels(gappsRuntimeMetadata(androidVersion)),
  );
}
