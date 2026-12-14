export const containerImageBuildKinds = [
  'dockerfile_overlay',
  'redroid_gapps_patch',
] as const;
export type ContainerImageBuildKind = (typeof containerImageBuildKinds)[number];

export const containerImageBuildCacheStates = [
  'not_applicable',
  'hit',
  'miss',
  'built',
] as const;
export type ContainerImageBuildCacheState =
  (typeof containerImageBuildCacheStates)[number];
