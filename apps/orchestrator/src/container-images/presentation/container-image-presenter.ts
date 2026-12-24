import type {
  ImageBuildContextFile,
  ImageBuildJob,
  ImageBuildRecipe,
} from '@rebroid/core/contracts/container-images';
import type { ContainerImageBuildContextFile } from '../entities/container-image-build-context-file.entity';
import type { ContainerImageBuildDefinition } from '../entities/container-image-build-definition';
import type { ContainerImageBuildJob } from '../entities/container-image-build-job.entity';
import type { ContainerImageBuildRecipe } from '../entities/container-image-build-recipe.entity';

export const presentBuildContextFile = (
  file: ContainerImageBuildContextFile,
): ImageBuildContextFile => ({
  id: file.id,
  originalName: file.originalName,
  contextPath: file.contextPath,
  storedPath: file.storedPath,
  sizeBytes: file.sizeBytes,
  sha256: file.sha256,
  createdAt: file.createdAt.toISOString(),
});

const presentDefinition = (definition: ContainerImageBuildDefinition) => ({
  id: definition.id,
  targetImage: definition.targetImage,
  baseImage: definition.baseImage,
  runtimeKind: definition.runtimeKind,
  androidVersion: definition.androidVersion,
  architecture: definition.architecture,
  gmsMode: definition.gmsMode,
  signatureSpoofing: definition.signatureSpoofing,
  dockerfile: definition.dockerfile,
  contextFileIdsJson: definition.contextFileIdsJson,
  createdAt: definition.createdAt.toISOString(),
  updatedAt: definition.updatedAt.toISOString(),
});

export const presentBuildRecipe = (
  recipe: ContainerImageBuildRecipe,
): ImageBuildRecipe => ({
  ...presentDefinition(recipe),
  name: recipe.name,
});

export const presentBuildJob = (
  job: ContainerImageBuildJob,
): ImageBuildJob => ({
  ...presentDefinition(job),
  recipeId: job.recipeId,
  status: job.status,
  buildKind: job.buildKind,
  workflow: job.workflow,
  phase: job.phase,
  resolvedBaseDigest: job.resolvedBaseDigest,
  mindTheGappsRevision: job.mindTheGappsRevision,
  packageSha256: job.packageSha256,
  cacheState: job.cacheState,
  validationResults: job.validationResults,
  logTail: job.logTail,
  imageId: job.imageId,
  error: job.error,
  startedAt: job.startedAt?.toISOString() ?? null,
  finishedAt: job.finishedAt?.toISOString() ?? null,
});
